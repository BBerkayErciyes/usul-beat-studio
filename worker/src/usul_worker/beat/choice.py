"""What was chosen for the layers of a song: off, or another sound.

Works on a finished song, so a choice never moves a random stream: the other layers stay note for note. Layers
that a style does not write are written here from its harmony. Standard library only.
"""

from collections.abc import Callable, Mapping
from dataclasses import replace

from usul_worker.beat.arrange import Part, Song, compose, gaps_of, shift_of
from usul_worker.beat.song import BAR, STEP, Note, cut
from usul_worker.beat.style import Style
from usul_worker.beat.writing import written_for


class NothingToPlay(ValueError):
    """What is left on is silent in the song of this seed."""


LAYERS = (
    "kick",
    "snare",
    "hats",
    "808",
    "pad",
    "atmosphere",
    "melody",
    "counter",
    "texture",
    "transitions",
)
AUTO, OFF = "auto", "off"
RHYTHM = "rhythm"  # Which groove plays. Unlike a layer it is decided before the song is written.
FINISH, POLISHED = "finish", "polished"  # How it is mixed. It has nothing to do with the notes.
CHOICES = (RHYTHM, FINISH, *LAYERS)

# The tracks of a layer. The track of the motifs is the melody, whatever it is called.
_TRACKS = {
    "kick": ("kick",),
    "snare": ("snare", "percussion"),
    "hats": ("hats",),
    "808": ("808",),
    "pad": ("pad", "choir", "strings", "horns", "keys"),
    "atmosphere": ("atmosphere", "growl"),
    "melody": ("melody", "brass", "piano", "chant", "toll", "pulse", "lead"),
    "counter": ("counter", "pluck", "second"),
    "texture": ("groan", "haze", "vinyl"),
    "transitions": (),
}
_LAYER_OF = {track: layer for layer, tracks in _TRACKS.items() for track in tracks}
_KINDS = {"kick": "kick", "snare": "snare", "hats": "hat", "808": "808"}
# The track that plays a melody sound, and the middle of the range in which it sounds as intended.
_MELODIES = {
    "bell": ("melody", 70),
    "piano": ("piano", 46),
    "brass": ("brass", 52),
    "strings": ("strings", 50),
    "chant": ("chant", 55),
    "toll": ("toll", 53),
    # These share a track: the song says which of them plays.
    "kalimba": ("lead", 70),
    "vibes": ("lead", 70),
    "harp": ("lead", 67),
    "marimba": ("lead", 68),
    "lute": ("lead", 66),
    "e-piano": ("lead", 64),
    "felt-piano": ("lead", 62),
    "music-box": ("lead", 74),
    "celesta": ("lead", 72),
    "nylon": ("lead", 62),
    "clean-guitar": ("lead", 62),
    "palm-guitar": ("lead", 58),
    "pizzicato": ("lead", 64),
    "synth-pluck": ("lead", 67),
    "cowbell": ("lead", 70),
    "cowbell-low": ("lead", 58),
    "cowbell-hot": ("lead", 69),
    "flute": ("lead", 72),
    "reed": ("lead", 64),
    "muted-horn": ("lead", 65),
    "violin": ("lead", 69),
    "vox": ("lead", 67),
    "sine-lead": ("lead", 72),
    "square-lead": ("lead", 67),
    "saw-lead": ("lead", 67),
    "organ": ("lead", 62),
}
_COUNTERS = {
    "glass": ("counter", 76),
    "pluck": ("pluck", 72),
    "flute": ("second", 76),
    "violin": ("second", 74),
    "vox": ("second", 70),
    "sine-lead": ("second", 74),
    "bowed-glass": ("second", 74),
    "music-box": ("second", 78),
    "muted-horn": ("second", 67),
}
_ANSWERING = ("hook", "break", "switch")  # Sections with room for a second melody, by the start of the name.
_SWELLS, _HITS = ("riser", "reverse", "swell"), ("impact", "boom", "crash")

Tracks = dict[str, tuple[Note, ...]]


def song_with(
    style: Style,
    seed: int,
    length: str,
    chosen: Mapping[str, str],
    *,
    bpm: int | None = None,
    tonic: int | None = None,
) -> Song:
    """The song of a seed with everything that was chosen for it."""
    rhythm = chosen.get(RHYTHM, AUTO)
    if rhythm != AUTO and rhythm not in style.grooves:
        raise ValueError(f"this style has no rhythm {rhythm}")
    song = compose(style, seed, length, bpm=bpm, tonic=tonic, rhythm="" if rhythm == AUTO else rhythm)
    if chosen.get(FINISH, AUTO) not in (AUTO, *style.choices.get(FINISH, ())):
        raise ValueError(f"this style has no mix {chosen[FINISH]}")
    return with_choices(
        song, style, {name: sound for name, sound in chosen.items() if name in LAYERS or name not in CHOICES}
    )


def with_choices(song: Song, style: Style, chosen: Mapping[str, str]) -> Song:
    """`chosen` has the layers that are not on auto. An id that the style does not offer is a ValueError."""
    chosen = {layer: sound for layer, sound in chosen.items() if sound != AUTO}
    for layer, sound in chosen.items():
        if layer not in LAYERS:
            raise ValueError(f"there is no layer {layer}")
        if sound != OFF and sound not in style.choices.get(layer, ()):
            raise ValueError(f"this style has no sound {sound} for the layer {layer}")
    if not chosen:
        return song
    style = written_for(style, song.beat.seed)

    sounds = {_KINDS[layer]: sound for layer, sound in chosen.items() if layer in _KINDS and sound != OFF}
    for layer, known in (("melody", _MELODIES), ("counter", _COUNTERS)):
        track, _ = known.get(chosen.get(layer, AUTO), ("", 0))
        if track in ("lead", "second"):
            sounds[track] = chosen[layer]
    octaves = _octaves(song, style, chosen.get("melody", AUTO))
    parts = []
    for part in song.parts:
        beat = replace(part.beat, sounds={**part.beat.sounds, **sounds})
        tracks = _tracks(replace(part, beat=beat), song, style, chosen, octaves)
        section, entry = part.section, part.entry
        if "transitions" in chosen:
            kept = {"swells": _SWELLS, "impacts": _HITS}.get(chosen["transitions"], ())
            # What the notes do at the end of a part stays: drop, roll and fill belong to the drums.
            ends = tuple(
                name
                for name in entry.end
                if name in kept
                or name in ("drop", "roll", "fill")
                or (chosen["transitions"] != OFF and name in ("sweep", "stop"))
            )
            entry = replace(entry, start=tuple(name for name in entry.start if name in kept), end=ends)
            if "crash" not in kept:
                section = replace(section, crash_bars=())
        parts.append(replace(part, beat=beat, section=section, entry=entry, tracks=tracks))
    pad = chosen["pad"] if chosen.get("pad", OFF) != OFF else song.pad
    result = replace(
        song, beat=replace(song.beat, sounds={**song.beat.sounds, **sounds}), pad=pad, parts=tuple(parts)
    )
    if not next(part for part in result.parts if part.name == "hook").tracks:
        raise NothingToPlay("nothing is left to play")
    return result


def layer_of(track: str, motif: str) -> str:
    """The layer that a track belongs to, where the motif plays on the track `motif`."""
    return "melody" if track == motif else _LAYER_OF[track]


def _motif_track(style: Style, part: Part) -> str:
    return style.music[part.beat.colour].motif_track


def _octaves(song: Song, style: Style, sound: str) -> int:
    """Half steps that bring the motif into the range of its new instrument. The same for the whole song."""
    if sound not in _MELODIES:
        return 0
    pitches = [note.pitch for part in song.parts for note in part.tracks.get(_motif_track(style, part), ())]
    return _nearest_octave(pitches, _MELODIES[sound][1])


def _nearest_octave(pitches: list[int], middle: int) -> int:
    return 12 * round((middle - sum(pitches) / len(pitches)) / 12) if pitches else 0


def _tracks(part: Part, song: Song, style: Style, chosen: Mapping[str, str], octaves: int) -> Tracks:
    motif = _motif_track(style, part)
    tracks = dict(part.tracks)
    melody = tracks.pop(motif, ())
    playing = bool(melody) or any(name in tracks for name in (*_TRACKS["pad"], *_TRACKS["atmosphere"]))

    def drop(*names: str) -> None:
        for name in names:
            tracks.pop(name, None)

    for layer, sound in chosen.items():
        if sound == OFF:
            drop(*_TRACKS[layer])

    def written(name: str, write: Callable[[], list[Note]]) -> None:
        """Adds a track that the style does not have here, with the pauses of the section."""
        if name not in tracks and playing and (notes := _with_pauses(part, motif, write())):
            tracks[name] = notes

    pad, bed = chosen.get("pad", OFF), chosen.get("atmosphere", OFF)
    if pad != OFF and "pad" not in tracks:
        drop(*_TRACKS["pad"])
        written("pad", lambda: _chords(part, style))
    if bed != OFF:
        name, other = ("atmosphere", "growl") if bed == "drone" else ("growl", "atmosphere")
        drop(other)
        # The sound of its own for a drone, a low tone every fourth bar for a growl.
        written(name, lambda: _tones(part, 36, 0, 128) if bed == "drone" else _tones(part, 24, 32, 24, 4))
    texture = chosen.get("texture", OFF)
    if texture != OFF:
        drop(*(each for each in _TRACKS["texture"] if each != texture))
        write = {
            "groan": lambda: _tones(part, 45, 48, 13, 4),
            "haze": lambda: _chords(part, style, 12, 2),
            "vinyl": lambda: _tones(part, 45, 0, 128),
        }
        written(texture, write[texture])

    choice = chosen.get("melody", AUTO)
    if choice == AUTO and melody:
        tracks[motif] = melody
    elif choice != OFF and melody:
        name = _MELODIES[choice][0]
        moved = tuple(replace(note, pitch=note.pitch + octaves) for note in melody)
        # The instrument may already play something else here, such as strings under a bell.
        tracks[name] = tuple(sorted(tracks.get(name, ()) + moved))
    counter = chosen.get("counter", OFF)
    if counter != OFF and part.name.startswith(_ANSWERING) and playing:
        name, middle = _COUNTERS[counter]
        drop(*(each for each in _TRACKS["counter"] if each != name))
        written(name, lambda: _answer(part, style, melody, middle))
    # In the order in which the style lists them, so that sums do not depend on the choice.
    order = [name for name in part.tracks if name in tracks]
    return {name: tracks[name] for name in (*order, *(name for name in tracks if name not in order))}


def _with_pauses(part: Part, motif: str, notes: list[Note]) -> tuple[Note, ...]:
    """A written layer is silent where the motif of the style is."""
    result = tuple(sorted(notes))
    for gap in gaps_of(part.section, part.entry):
        if motif in gap.tracks:
            start = gap.bar * BAR + gap.step * STEP
            result = cut(result, start, start + gap.steps * STEP)
    return result


def _tones(part: Part, lowest: int, step: int, steps: int, every: int = 8) -> list[Note]:
    """The tonic, from `lowest` up, once in every so many bars."""
    pitch = lowest + (part.beat.tonic - lowest) % 12
    end = part.section.bars * BAR
    starts = range(step * STEP, end, every * BAR)
    return [Note(start, min(steps * STEP, end - start), pitch, 100) for start in starts]


def _chord(part: Part, style: Style, number: int) -> tuple[int, ...]:
    """The chord with this number: as the style has written it, or its root and fifth."""
    of = style.music[part.beat.colour]
    chords = of.beds.get("pad", ())
    if chords:
        shift = shift_of(style, part.beat.tonic)
        return tuple(pitch + shift for pitch in chords[number % len(chords)])
    root = 48 + (part.beat.tonic + style.chord_roots[number % len(style.chord_roots)]) % 12
    return (root, root + 7, root + 12)


def _chords(part: Part, style: Style, up: int = 0, highest: int = 9) -> list[Note]:
    each = 8 // len(style.chord_roots)  # Bars of a chord.
    return [
        Note(each * number * BAR, each * BAR, pitch + up, 100)
        for number in range((part.section.bars + each - 1) // each)
        for pitch in _chord(part, style, number)[-highest:]
    ]


def _answer(part: Part, style: Style, melody: tuple[Note, ...], middle: int) -> list[Note]:
    """Two notes of each chord, in the bar of the two in which the melody has less to say."""
    notes = []
    for number in range(part.section.bars // 2):
        busy = [sum(note.tick // BAR == 2 * number + bar for note in melody) for bar in (0, 1)]
        bar = 2 * number + (1 if busy[1] <= busy[0] else 0)
        high, low = sorted(_chord(part, style, bar // (8 // len(style.chord_roots))))[:-3:-1]
        octave = _nearest_octave([high, low], middle)
        for step, steps, pitch in ((4, 4, high), (8, 6, low)):
            notes.append(Note(bar * BAR + step * STEP, steps * STEP, pitch + octave, 84))
    return notes
