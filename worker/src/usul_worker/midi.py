"""Beat to a type 1 MIDI file, and back to plain notes for checks."""

from dataclasses import dataclass
from io import BytesIO

from mido import Message, MetaMessage, MidiFile, MidiTrack

from usul_worker.beat.model import PPQ, Beat, Pattern, Stroke, Track

PERCUSSION_CHANNEL = 9  # Channel 10 in the General MIDI numbering that starts at 1.
NOTE_TICKS = 60

TRACK_NAMES = {Track.DARBUKA: "Darbuka", Track.TRAP: "Trap Drums"}
LEARNED_DRUMS_NAME = "Drums"  # The track of the drum kit when a model wrote it.

# General MIDI has no darbuka. Its strokes use the conga notes, so any GM drum set plays them.
GM_NOTES = {
    Stroke.DUM: 64,  # Low Conga
    Stroke.TEK: 63,  # Open Hi Conga
    Stroke.KA: 62,  # Mute Hi Conga
    Stroke.KICK: 36,  # Bass Drum 1
    Stroke.SNARE: 38,  # Acoustic Snare
    Stroke.CLAP: 39,  # Hand Clap
    Stroke.CLOSED_HAT: 42,  # Closed Hi-Hat
    Stroke.OPEN_HAT: 46,  # Open Hi-Hat
}


@dataclass(frozen=True, slots=True, order=True)
class MidiNote:
    tick: int
    note: int
    velocity: int
    duration: int


def write_midi(beat: Beat) -> bytes:
    pattern = beat.audible
    numerator, denominator = pattern.usul.meter
    midi = MidiFile(type=1, ticks_per_beat=PPQ)

    conductor = MidiTrack()
    conductor.append(MetaMessage("track_name", name="usul-beat-studio", time=0))
    conductor.append(
        MetaMessage(
            "time_signature",
            numerator=numerator,
            denominator=denominator,
            clocks_per_click=24 * 4 // denominator,
            time=0,
        )
    )
    conductor.append(MetaMessage("set_tempo", tempo=pattern.tempo.microseconds_per_quarter, time=0))
    conductor.append(MetaMessage("end_of_track", time=pattern.total_ticks))
    midi.tracks.append(conductor)

    for track in pattern.tracks:
        midi.tracks.append(_note_track(pattern, track, track_name(beat, track)))

    buffer = BytesIO()
    midi.save(file=buffer)
    return buffer.getvalue()


def track_name(beat: Beat, track: Track) -> str:
    return LEARNED_DRUMS_NAME if beat.drums and track is Track.TRAP else TRACK_NAMES[track]


def notes_of(pattern: Pattern, track: Track) -> list[MidiNote]:
    """The notes of one track. A note ends before the next one of the same pitch and before the end."""
    events = sorted((e for e in pattern.events if e.track is track), key=pattern.position)
    next_tick: dict[Stroke, int] = {}
    notes = []
    for event in reversed(events):
        tick = pattern.position(event)
        limit = next_tick.get(event.stroke, pattern.total_ticks + 1) - tick - 1
        notes.append(MidiNote(tick, GM_NOTES[event.stroke], event.velocity, min(NOTE_TICKS, limit)))
        next_tick[event.stroke] = tick
    return sorted(notes)


def _note_track(pattern: Pattern, track: Track, name: str) -> MidiTrack:
    messages = []
    for note in notes_of(pattern, track):
        # At the same tick, note_off comes first.
        messages.append((note.tick, 1, note.note, note.velocity))
        messages.append((note.tick + note.duration, 0, note.note, 0))

    midi_track = MidiTrack()
    midi_track.append(MetaMessage("track_name", name=name, time=0))
    now = 0
    for tick, is_on, note, velocity in sorted(messages):
        kind = "note_on" if is_on else "note_off"
        midi_track.append(
            Message(kind, channel=PERCUSSION_CHANNEL, note=note, velocity=velocity, time=tick - now)
        )
        now = tick
    midi_track.append(MetaMessage("end_of_track", time=pattern.total_ticks - now))
    return midi_track


def read_notes(data: bytes) -> dict[str, list[MidiNote]]:
    """Notes per track name, in absolute ticks."""
    result = {}
    for track in MidiFile(file=BytesIO(data)).tracks:
        now = 0
        sounding: dict[int, tuple[int, int]] = {}
        notes = []
        for message in track:
            now += message.time
            if message.type == "note_on" and message.velocity > 0:
                sounding[message.note] = (now, message.velocity)
            elif message.type in ("note_on", "note_off"):
                start, velocity = sounding.pop(message.note)
                notes.append(MidiNote(start, message.note, velocity, now - start))
        if notes:
            result[track.name] = sorted(notes)
    return result
