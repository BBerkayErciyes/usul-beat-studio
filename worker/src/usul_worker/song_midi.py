"""A loop to a type 1 MIDI file: drums on the percussion channel, a track per instrument, 808 slides as bends.

No DAW is assumed. Textures (groan, growl) and transitions are audio only, and so are the pitch changes of hat
rolls.
"""

from io import BytesIO
from itertools import pairwise

import numpy as np
from mido import Message, MetaMessage, MidiFile, MidiTrack, bpm2tempo

from usul_worker.beat.model import PPQ
from usul_worker.beat.song import GRID, Loop, Note

PERCUSSION = 9
DRUM_TRACKS = ("kick", "snare", "hats", "percussion")
DRUM_NOTES = {
    "kick": 36,
    "snap": 37,
    "snare": 38,
    "clap": 39,
    "closed_hat": 42,
    "open_hat": 46,
    "clank": 56,
    "rim": 37,
    "wood": 76,
    "rim-live": 37,
    "shaker": 70,
    "conga": 63,
    "conga-low": 64,
}
# Track name: channel, General MIDI program counted from 0.
INSTRUMENTS = {
    "808": (0, 38),
    "pad": (1, 89),
    "atmosphere": (2, 95),
    "melody": (3, 10),
    "counter": (4, 73),
    "octave": (5, 0),
    "pluck": (6, 24),
    "brass": (7, 61),
    "strings": (8, 48),
    "piano": (10, 0),
    "choir": (11, 52),
    "horns": (12, 60),
    "pulse": (13, 45),
    "chant": (14, 53),
    "toll": (15, 14),
    # A line, chords and a second line of any instrument, on the channels of the lines whose place they take.
    "lead": (3, 0),
    "second": (4, 73),
    "keys": (5, 4),
}
BEND_RANGE = 24  # Half steps, set in the file with RPN 0.
GLIDE_SECONDS = 0.09  # As in the engine.

Event = tuple[int, int, Message]  # Tick, order at the same tick, message.


def write_midi(loop: Loop) -> bytes:
    midi = MidiFile(type=1, ticks_per_beat=PPQ)
    conductor = MidiTrack()
    conductor.append(MetaMessage("track_name", name=f"usul-beat-studio {loop.id}", time=0))
    conductor.append(MetaMessage("time_signature", numerator=4, denominator=4, time=0))
    conductor.append(MetaMessage("set_tempo", tempo=bpm2tempo(loop.bpm), time=0))
    conductor.append(MetaMessage("end_of_track", time=loop.total_ticks))
    midi.tracks.append(conductor)

    drums = [note for track in DRUM_TRACKS for note in loop.tracks.get(track, ())]
    keys = [(note, DRUM_NOTES[note.lane]) for note in drums]
    midi.tracks.append(_track("drums", loop, _notes(keys, PERCUSSION, loop.total_ticks)))
    for name, (channel, program) in INSTRUMENTS.items():
        notes = loop.tracks.get(name, ())
        if not notes:
            continue
        setup: list[Event] = [(0, 0, Message("program_change", channel=channel, program=program))]
        if name == "808":
            events = _bass(loop, notes, channel)
        else:
            events = _notes([(note, note.pitch) for note in notes], channel, loop.total_ticks)
        midi.tracks.append(_track(name, loop, setup + events))

    buffer = BytesIO()
    midi.save(file=buffer)
    return buffer.getvalue()


def _notes(notes: list[tuple[Note, int]], channel: int, end: int) -> list[Event]:
    """A note ends before the next one of the same key and before the end of the loop."""
    following: dict[int, int] = {}
    events = []
    for note, key in sorted(notes, key=lambda pair: pair[0].tick, reverse=True):
        off = min(note.tick + note.length, following.get(key, end), end)
        following[key] = note.tick
        events.append((note.tick, 3, Message("note_on", channel=channel, note=key, velocity=note.velocity)))
        events.append((off, 1, Message("note_off", channel=channel, note=key, velocity=0)))
    return events


def _bass(loop: Loop, notes: tuple[Note, ...], channel: int) -> list[Event]:
    """Each phrase is one held note. Its slides move the pitch wheel."""
    events: list[Event] = []
    for number, value in ((101, 0), (100, 0), (6, BEND_RANGE), (38, 0)):
        events.append((0, 0, Message("control_change", channel=channel, control=number, value=value)))
    phrases: list[list[Note]] = []
    for note in sorted(notes):
        if note.slide and phrases:
            phrases[-1].append(note)
        else:
            phrases.append([note])

    glide = round(GLIDE_SECONDS / loop.seconds_per_tick / GRID) * GRID
    for phrase in phrases:
        first, last = phrase[0], phrase[-1]
        start, end = first.tick, min(last.tick + last.length, loop.total_ticks)
        events.append((start, 2, _bend(channel, 0)))
        on = Message("note_on", channel=channel, note=first.pitch, velocity=first.velocity)
        events.append((start, 3, on))
        for before, note in pairwise(phrase):
            length = min(glide, note.length)
            for tick in range(0, length + 1, GRID):
                part = (1 - np.cos(np.pi * tick / length)) / 2
                semitones = before.pitch + (note.pitch - before.pitch) * part - first.pitch
                events.append((note.tick + tick, 2, _bend(channel, semitones)))
        off = Message("note_off", channel=channel, note=first.pitch, velocity=0)
        events.append((end, 1, off))
    return events


def _bend(channel: int, semitones: float) -> Message:
    value = int(np.clip(round(semitones / BEND_RANGE * 8192), -8192, 8191))
    return Message("pitchwheel", channel=channel, pitch=value)


def _track(name: str, loop: Loop, events: list[Event]) -> MidiTrack:
    track = MidiTrack()
    track.append(MetaMessage("track_name", name=name, time=0))
    now = 0
    for tick, _, message in sorted(events, key=lambda event: event[:2]):
        track.append(message.copy(time=tick - now))
        now = tick
    track.append(MetaMessage("end_of_track", time=loop.total_ticks - now))
    return track
