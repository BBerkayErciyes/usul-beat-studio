"""Writes the harmony and the melodies of a song from the material of its style and a seed.

The result is the same style with finished music, as if somebody had written it for this seed. What comes
after (arrangement, layer choices, sound, MIDI) does not know the difference. Standard library only.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import replace
from itertools import pairwise
from random import Random

from usul_worker.beat.chance import chance, pick
from usul_worker.beat.style import Comp, Music, Progression, Style, Written

SCALES = {
    "harmonic_minor": (0, 2, 3, 5, 7, 8, 11),
    "phrygian": (0, 1, 3, 5, 7, 8, 10),
    "natural_minor": (0, 2, 3, 5, 7, 8, 10),
    "dorian": (0, 2, 3, 5, 7, 9, 10),
    "major": (0, 2, 4, 5, 7, 9, 11),
    "lydian": (0, 2, 4, 6, 7, 9, 11),
    "mixolydian": (0, 2, 4, 5, 7, 9, 10),
    "phrygian_dominant": (0, 1, 4, 5, 7, 8, 10),
    "hungarian_minor": (0, 2, 3, 6, 7, 8, 11),
}
CHORDS = {
    "min": (0, 3, 7),
    "maj": (0, 4, 7),
    "fifth": (0, 7),
    "sus2": (0, 2, 7),
    "sus4": (0, 5, 7),
    "min7": (0, 3, 7, 10),
    "maj7": (0, 4, 7, 11),
    "dom7": (0, 4, 7, 10),
    "min9": (0, 3, 7, 10, 14),
    "maj9": (0, 4, 7, 11, 14),
    "dom9": (0, 4, 7, 10, 14),
    "dom7b9": (0, 4, 7, 10, 13),
    "min6": (0, 3, 7, 9),
    "min_add9": (0, 3, 7, 14),
    "maj_add9": (0, 4, 7, 14),
}
BARS = 8
SEGMENT = 2  # Bars of a phrase. A form has a letter for each.
# How a melody moves, in notes of the scale from where it starts. Read again from the start when it is longer.
SHAPES: Mapping[str, tuple[int, ...]] = {
    "arch": (0, 1, 2, 4, 3, 2, 1, 0),
    "fall": (5, 4, 3, 2, 1, 0, -1, -2),
    "rise": (-2, 0, 1, 2, 3, 4, 5, 4),
    "wave": (0, 2, 1, 3, 2, 4, 3, 1),
    "turn": (0, 1, 0, -1, -2, 0, 2, 1),
    "leap": (0, 5, 4, 3, 1, 2, 0, -1),
    "pendulum": (0, 4, 0, 3, 0, 5, 0, 2),
    "broken": (0, 2, 4, 7, 4, 2, 4, 0),
    "broken_down": (7, 4, 2, 0, 2, 4, 2, 0),
    "sigh": (4, 3, 5, 4, 2, 1, 3, 2),
    "drop": (6, 2, 4, 0, 3, -1, 2, 0),
    "climb": (0, 2, 1, 2, 3, 5, 4, 5),
}
# A letter for two bars: the phrase, another one, a third one. "v" is the first with another end, "-" a rest.
FORMS = ("aaba", "abac", "avab", "abav", "aabv", "a-av", "ab-v", "abcb", "a-ba", "abca")
STRONG, WEAK, LAST = 104, 86, 94
REACH = 10  # Half steps from the middle of the instrument.
MOST_ALIKE = 2  # A pitch is played this many times in a row at most.

Notes = list[tuple[int, float, float, int, int]]  # Bar, step, steps, pitch, velocity.


def stream(style: Style, seed: int, name: str) -> Random:
    return Random(f"{style.streams}:{seed}:{name}")


def dealt[T](
    style: Style, seed: int, name: str, cards: Sequence[T], ahead: int = 0, kind: Callable[[T], object] = id
) -> T:
    """Seeds that follow each other get different cards. Each round starts one card further, so that two decks
    of the same length do not run side by side. Cards of one `kind` are kept apart too.
    """
    count = len(cards)
    rng = Random(f"{style.streams}:deck {name}")
    for _ in range(500):
        order = sorted(range(count), key=lambda _: rng.random())
        kinds = [kind(cards[index]) for index in order]
        # A step is one card, or two where a round ends. Ids always differ, so most decks are shuffled once.
        if len(set(kinds)) == 1 or all(
            kinds[at] != kinds[(at + step) % count] for at in range(count) for step in (1, 2) if step % count
        ):
            break
    return cards[order[(seed + seed // count + ahead) % count]]


def written_for(style: Style, seed: int) -> Style:
    """The style itself if its music is finished already."""
    if style.writing is None:
        return style
    of = style.writing
    progression = dealt(style, seed, "harmony", of.progressions)
    palettes = of.palettes
    if style.heard and seed in style.heard.seeds:
        palettes = palettes[: style.heard.palettes]
    palette = dealt(style, seed, "palette", palettes, kind=lambda each: each.lead)
    scale = SCALES[progression.mode]
    chords = _voicings(progression, 60)
    rhythms = palette.rhythms or tuple(of.rhythms)
    motifs = tuple(
        _melody(
            stream(style, seed, f"melody {number}"),
            progression,
            scale,
            palette.middle,
            of.rhythms[dealt(style, seed, "rhythm " + "+".join(rhythms), rhythms, number)],
            of.rhythms[pick(stream(style, seed, f"answer {number}"), rhythms)],
            SHAPES[dealt(style, seed, "shape", tuple(SHAPES), 3 * number)],
            dealt(style, seed, "form", FORMS, number),
        )
        for number in range(3)
    )
    accents: dict[str, tuple] = {}
    if palette.keys:
        comp = dealt(style, seed, "comp " + "+".join(palette.comps), palette.comps)
        accents["keys"] = _comped(of.comps[comp], chords)
    beds: dict[str, tuple] = {}
    if "haze" in of.beds:  # The two highest notes of each chord, an octave above it.
        beds["haze"] = tuple(tuple(pitch + 12 for pitch in chord[-2:]) for chord in chords)
    if palette.pad:
        beds["pad"] = chords
    if "atmosphere" in of.beds:
        beds["atmosphere"] = ((48, 55),)
    if "growl" in of.beds:
        accents["growl"] = ((2, 8, 24, 36, 100), (6, 8, 24, 36, 100))
    second = _guide(progression, palette.second_middle, stream(style, seed, "second"))
    instruments = {"lead": palette.lead}
    instruments |= {"keys": palette.keys} if palette.keys else {}
    instruments |= {"second": palette.second} if palette.second else {}
    music = Music(
        beds=beds,
        motif_track="lead",
        motifs=motifs,
        accents=accents,
        lift={"second": second} if palette.second else {},
        hall_seconds=palette.hall_seconds,
        levels=palette.levels,
        opening=0,
        instruments=instruments,
    )
    return replace(
        style,
        writing=None,
        mode=progression.mode,
        reference_tonic=0,
        chord_roots=tuple(root for root, _ in progression.chords),
        pads=(palette.pad,) if palette.pad else (),
        music={groove.colour: music for groove in style.grooves.values()},
    )


# Harmony


def _voicings(progression: Progression, middle: int) -> tuple[tuple[int, ...], ...]:
    """Each chord in the position in which its voices move least. Five notes leave their root to the bass."""
    result: list[tuple[int, ...]] = []
    for root, kind in progression.chords:
        tones = CHORDS[kind]
        classes = sorted({(root + tone) % 12 for tone in (tones[1:] if len(tones) > 4 else tones)})
        candidates = []
        for turn in range(len(classes)):
            turned = classes[turn:] + classes[:turn]
            for octave in (3, 4, 5):
                low = 12 * octave + turned[0]
                voices = [low]
                for each in turned[1:]:
                    voices.append(voices[-1] + (each - voices[-1]) % 12)
                candidates.append(tuple(voices))
        before = result[-1] if result else None

        def cost(voices: tuple[int, ...], before: tuple[int, ...] | None = before) -> float:
            height = abs(sum(voices) / len(voices) - middle)
            if before is None:
                return height
            return sum(min(abs(voice - old) for old in before) for voice in voices) + 0.6 * height

        result.append(min(candidates, key=lambda voices: (cost(voices), voices)))
    return tuple(result)


def _tones(chord: tuple[int, str]) -> set[int]:
    root, kind = chord
    return {(root + tone) % 12 for tone in CHORDS[kind]}


def _ladder(chord: tuple[int, str], scale: Sequence[int]) -> list[int]:
    """The notes to play over a chord. A note of the scale gives way to a chord note half a step beside it."""
    tones = _tones(chord)
    classes = {
        each
        for each in scale
        if each in tones or not any((each + side) % 12 in tones - set(scale) for side in (1, -1))
    } | tones
    return [pitch for pitch in range(24, 109) if pitch % 12 in classes]


def _nearest(notes: Sequence[int], pitch: float) -> int:
    return min(range(len(notes)), key=lambda index: (abs(notes[index] - pitch), notes[index]))


# Melody


def _melody(
    rng: Random,
    progression: Progression,
    scale: Sequence[int],
    middle: int,
    rhythm: Sequence[tuple[float, float]],
    other: Sequence[tuple[float, float]],
    shape: Sequence[int],
    form: str,
) -> tuple[tuple[int, float, float, int, int], ...]:
    contrast = SHAPES[pick(rng, tuple(name for name, each in SHAPES.items() if each != tuple(shape)))]
    third = SHAPES[pick(rng, tuple(SHAPES))]
    phrases = {"a": (rhythm, shape), "b": (other, contrast), "c": (rhythm, third)}
    start = pick(rng, (0, 0, 1, 2))  # Not every melody starts with the first note of its shape.
    notes: Notes = []
    for number, letter in enumerate(form):
        if letter == "-":
            continue
        steps, moves = phrases["a" if letter == "v" else letter]
        phrase = _phrase(progression, scale, middle, steps, moves, start, SEGMENT * number, letter == "v")
        if number == len(form) - 1:
            phrase = _ended(phrase, progression)
        notes += phrase
    return tuple(_loosened(notes, progression, scale))


def _phrase(
    progression: Progression,
    scale: Sequence[int],
    middle: int,
    rhythm: Sequence[tuple[float, float]],
    moves: Sequence[int],
    start: int,
    bar: int,
    varied: bool,
) -> Notes:
    """Two bars. It starts from the chord note nearest to the middle, so it goes along with the harmony."""
    notes: Notes = []
    anchor: float | None = None
    center = sum(moves) / len(moves)
    for number, (step, steps) in enumerate(rhythm):
        at = bar + int(step // 16)
        chord = progression.chord_at(at)
        ladder = _ladder(chord, scale)
        tones = _tones(chord)
        if anchor is None:
            chordal = [pitch for pitch in ladder if pitch % 12 in tones]
            anchor = chordal[_nearest(chordal, middle)]
        move = moves[(start + number) % len(moves)]
        if varied and number >= 0.6 * len(rhythm):
            move = 1 - move
        index = _nearest(ladder, anchor) + round(move - center)
        pitch = ladder[index]
        strong = step % 8 == 0 or steps >= 4
        if strong and pitch % 12 not in tones:
            chordal = [each for each in ladder if each % 12 in tones]
            pitch = chordal[_nearest(chordal, pitch)]
        if abs(pitch - middle) > REACH:
            pitch += 12 if pitch < middle else -12
        notes.append((at, step % 16, steps, pitch, STRONG if step % 4 == 0 else WEAK))
    return notes


def _ended(phrase: Notes, progression: Progression) -> Notes:
    """The last note rests on its chord."""
    if not phrase:
        return phrase
    bar, step, steps, pitch, _ = phrase[-1]
    tones = _tones(progression.chord_at(bar))
    chordal = [each for each in range(pitch - 6, pitch + 7) if each % 12 in tones]
    pitch = chordal[_nearest(chordal, pitch)]
    return [*phrase[:-1], (bar, step, steps, pitch, LAST)]


def _loosened(notes: Notes, progression: Progression, scale: Sequence[int]) -> Notes:
    """No pitch comes more than MOST_ALIKE times in a row, also when the loop comes round."""
    result: Notes = []
    for bar, step, steps, pitch, velocity in notes:
        if len(result) >= MOST_ALIKE and all(note[3] == pitch for note in result[-MOST_ALIKE:]):
            chord = progression.chord_at(bar)
            tones = _tones(chord)
            others = [each for each in _ladder(chord, scale) if each % 12 in tones and each != pitch]
            pitch = others[_nearest(others, pitch)]
        result.append((bar, step, steps, pitch, velocity))
    return result


def longest_repeat(notes: Sequence[tuple]) -> int:
    """How often the same pitch is played in a row."""
    longest = run = 1
    for before, note in pairwise(notes):
        run = run + 1 if before[3] == note[3] else 1
        longest = max(longest, run)
    return longest


# Second line and comping


def _guide(progression: Progression, middle: int, rng: Random) -> tuple:
    """Long notes: the third or the seventh of each chord, whichever is nearer to the note before."""
    notes = []
    before = middle + int(rng.random() * 5) - 2
    split = chance(rng, 0.5)
    for number in range(BARS // SEGMENT):
        chord = progression.chord_at(SEGMENT * number)
        root, kind = chord
        tones = CHORDS[kind]
        guides = {(root + tone) % 12 for tone in (tones[1], tones[-1])}
        choices = [pitch for pitch in range(middle - 8, middle + 9) if pitch % 12 in guides]
        pitch = choices[_nearest(choices, before)]
        after = progression.chord_at(SEGMENT * number + 1)
        if split or after != chord:
            inner = [p for p in range(middle - 8, middle + 9) if p % 12 in _tones(after) and p != pitch]
            moved = inner[_nearest(inner, pitch)]
            notes += [(2 * number, 0, 14, pitch, 96), (2 * number + 1, 0, 12, moved, 88)]
            before = moved
        else:
            notes.append((2 * number, 0, 26, pitch, 96))
            before = pitch
    return tuple(notes)


def _comped(comp: Sequence[Comp], chords: Sequence[tuple[int, ...]]) -> tuple:
    """The chords in the pattern of a player. A strum starts its notes one after the other."""
    notes = []
    bars_each = BARS // len(chords)
    for number in range(BARS // SEGMENT):
        for hit in comp:
            bar = SEGMENT * number + int(hit.step // 16)
            chord = chords[bar // bars_each]
            if hit.voices == "all":
                voices: Sequence[int] = chord
            elif hit.voices == "top":
                voices = chord[1:]
            else:
                voices = (chord[int(hit.voices) % len(chord)] + 12 * (int(hit.voices) // len(chord)),)
            for order, pitch in enumerate(voices):
                late = round(0.12 * order, 2) if len(voices) > 1 else 0
                notes.append((bar, hit.step % 16 + late, hit.steps - late, pitch, hit.velocity - 3 * order))
    return tuple(notes)


# Bass


def figured_bass(
    style: Style, figure: Sequence[Written], tonic: int, bounds: tuple[int, int]
) -> list[tuple[int, float, float, int, bool]]:
    """(bar, step, steps, pitch, slide) of eight bars. Degrees count notes over the chord: 0 is its root, 4
    its fifth, 7 its octave. "lead" is half a step below the next root.
    """
    scale = SCALES[style.mode]
    bars_each = BARS // len(style.chord_roots)
    roots = [
        bounds[0] + (tonic + style.chord_roots[bar // bars_each] - bounds[0]) % 12 for bar in range(BARS)
    ]
    result = []
    for bar in range(0, BARS, SEGMENT):
        for step, steps, degree, slide in figure:
            at = bar + int(step // 16)
            root = roots[at]
            if degree == "lead":
                pitch = roots[(at + 1) % BARS] - 1
            else:
                classes = {(tonic + each) % 12 for each in scale} | {root % 12}
                ladder = [pitch for pitch in range(root - 14, root + 27) if pitch % 12 in classes]
                walked = ladder[ladder.index(root) + int(degree)]
                # Fifths and octaves are pure, whatever the scale says.
                pitch = {4: root + 7, 7: root + 12, -3: root - 5}.get(int(degree), walked)
            result.append((at, step % 16, steps, pitch, slide))
    return result
