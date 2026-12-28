"""The two hand-written 8 bar loops of the sound test. Phase 2 replaces them with a generator and style files.

Written for this project from scale degrees. Nothing is transcribed. Bars and steps count from 0 here, a step
is a 16th note and each bar has 16.
"""

from collections.abc import Iterable

from usul_worker.beat.song import BAR, STEP, Loop, Note

# Pitches are MIDI note numbers: C4 is 60. The 808 plays between E1 (28) and D#2 (39), slides go higher.


def at(bar: int, step: float) -> int:
    return bar * BAR + round(step * STEP)


def note(bar: int, step: float, steps: float, pitch: int = 0, velocity: int = 100, **extra) -> Note:
    return Note(at(bar, step), round(steps * STEP), pitch, velocity, **extra)


def hits(lane: str, places: Iterable[tuple[int, float, int]]) -> list[Note]:
    return [note(bar, step, 0.5, velocity=velocity, lane=lane) for bar, step, velocity in places]


def roll(
    bar: int,
    step: float,
    steps: float,
    every: int,
    velocity: tuple[int, int],
    tune: tuple[float, float] = (0, 0),
) -> list[Note]:
    """Hats at `every` ticks, with a velocity and a pitch that move from the first value to the second."""
    start, count = at(bar, step), round(steps * STEP) // every
    result = []
    for number in range(count):
        part = number / max(count - 1, 1)
        result.append(
            Note(
                start + number * every,
                every,
                velocity=round(velocity[0] + (velocity[1] - velocity[0]) * part),
                lane="closed_hat",
                tune=tune[0] + (tune[1] - tune[0]) * part,
            )
        )
    return result


def pulse(
    bars: Iterable[int], every: int, rolls: list[Note], holes: Iterable[tuple[int, int]] = ()
) -> list[Note]:
    """The plain hi-hat line: every `every` steps, strong and weak in turn, silent at rolls and holes."""
    busy = [(each.tick, each.tick + each.length) for each in rolls]
    empty = set(holes)
    result = []
    for bar in bars:
        for step in range(0, 16, every):
            tick = at(bar, step)
            if (bar, step) in empty or any(start <= tick < end for start, end in busy):
                continue
            result.append(
                Note(
                    tick,
                    STEP,
                    velocity=104 if step % 4 == 0 else 74 if step % 2 == 0 else 62,
                    lane="closed_hat",
                )
            )
    return result


def chords(pitches_per_two_bars: list[tuple[int, ...]], velocity: int = 100) -> list[Note]:
    return [
        note(2 * index, 0, 32, pitch, velocity)
        for index, pitches in enumerate(pitches_per_two_bars)
        for pitch in pitches
    ]


def phrase(bar: int, notes: list[tuple[float, float, int]], velocity: int = 100) -> list[Note]:
    return [note(bar, step, steps, pitch, velocity) for step, steps, pitch in notes]


# Atmospheric Dark Trap: 144, F harmonic minor, i VI iv V, two bars each.


def dark() -> Loop:
    kicks, lows = [], []
    for pair, root in enumerate((29, 37, 34, 36)):
        first, second = 2 * pair, 2 * pair + 1
        kicks += [(first, 0, 127), (first, 7, 100), (first, 10, 114)]
        kicks += [(second, 0, 122), (second, 3, 96), (second, 10, 112), (second, 14, 90)]
        lows += [note(first, 0, 7, root, 118), note(first, 7, 3, root, 100), note(first, 10, 6, root, 110)]
        lows += [note(second, 0, 3, root, 112), note(second, 3, 7, root, 104)]
        if pair % 2:  # A slide to the octave at the end of every second chord.
            lows += [note(second, 10, 4, root, 112), note(second, 14, 2, root + 12, 100, slide=True)]
        else:
            lows += [note(second, 10, 4, root + 7, 108), note(second, 14, 2, root, 96)]

    rolls = (
        roll(1, 12, 4, 60, (55, 100))
        + roll(2, 6, 2, 80, (90, 60))
        + roll(3, 12, 4, 40, (80, 100), (0, -5))
        + roll(5, 4, 2, 30, (50, 90))
        + roll(5, 14, 2, 60, (96, 66))
        + roll(6, 10, 2, 80, (64, 92), (0, 4))
        + roll(7, 8, 4, 80, (60, 90))
        + roll(7, 12, 4, 40, (70, 110), (2, -3))
    )
    snares = [(bar, 8, 118) for bar in range(8)]

    melody = (
        phrase(0, [(0, 3, 72), (3, 3, 68), (6, 2, 67), (10, 6, 65)])
        + phrase(1, [(0, 3, 72), (3, 3, 73), (6, 4, 72)])
        + phrase(2, [(0, 3, 68), (3, 3, 65), (6, 2, 68), (10, 6, 72)])
        + phrase(3, [(0, 3, 73), (3, 3, 72), (6, 6, 68)])
        + phrase(4, [(0, 3, 72), (3, 3, 70), (6, 2, 65), (10, 6, 73)])
        + phrase(5, [(0, 3, 73), (3, 3, 72), (6, 6, 70)])
        + phrase(6, [(0, 3, 72), (3, 3, 67), (6, 2, 64), (10, 4, 67)])
        + phrase(7, [(0, 4, 76), (6, 2, 72), (8, 2, 70), (10, 4, 67)])
    )
    counter = (
        phrase(1, [(11, 5, 79)])
        + phrase(3, [(11, 5, 77)])
        + phrase(5, [(11, 5, 77)])
        + phrase(6, [(12, 4, 76)])
        + phrase(7, [(12, 4, 79)])
    )
    return Loop(
        "dark",
        "Atmospheric Dark Trap",
        144,
        8,
        {
            "kick": tuple(hits("kick", kicks)),
            "snare": tuple(hits("snare", snares) + hits("clap", snares)),
            "hats": tuple(
                pulse(range(8), 2, rolls, holes=[(2, 14), (6, 14)])
                + rolls
                + hits("open_hat", [(2, 14, 92), (6, 14, 100)])
            ),
            "percussion": tuple(
                hits("snap", [(1, 15, 70), (3, 15, 80), (5, 15, 70), (7, 14, 78), (7, 15, 96)])
            ),
            "808": tuple(lows),
            "pad": tuple(chords([(53, 60, 67, 68), (53, 61, 68, 72), (53, 61, 68, 70), (52, 60, 67, 70)])),
            "atmosphere": (note(0, 0, 128, 41, 100), note(0, 0, 128, 48, 80)),
            "melody": tuple(melody),
            "counter": tuple(counter),
        },
    )


# Hard Experimental Trap: 170, E phrygian, i II i vii, two bars each. The last beat of the loop is empty.


def hard() -> Loop:
    kicks, lows = [], []
    for pair, root in enumerate((28, 29, 28, 38)):
        first, second = 2 * pair, 2 * pair + 1
        kicks += [(first, 0, 127), (first, 3, 106), (first, 7, 118), (first, 10, 112)]
        kicks += [(second, 0, 127), (second, 6, 100), (second, 7, 114), (second, 11, 110)]
        lows += [note(first, 0, 3, root, 124), note(first, 3, 4, root, 112), note(first, 7, 3, root, 118)]
        lows += [note(first, 10, 4, root, 116), note(first, 14, 2, root + 12, 100, slide=True)]
        lows += [note(second, 0, 6, root, 124), note(second, 6, 1, root, 100), note(second, 7, 4, root, 118)]
        if pair < 3:
            kicks += [(second, 14, 96)]
            lows += [
                note(second, 11, 3, root + 1, 112, slide=True),
                note(second, 14, 2, root, 100, slide=True),
            ]
        else:  # The loop stops here for the riser.
            lows += [note(second, 11, 1, root + 12, 112, slide=True)]

    rolls = (
        roll(0, 14, 2, 60, (70, 104))
        + roll(1, 6, 2, 40, (100, 60), (0, -7))
        + roll(1, 12, 4, 80, (64, 96), (-3, 3))
        + roll(2, 10, 2, 30, (60, 96))
        + roll(3, 12, 4, 40, (70, 112), (-5, 7))
        + roll(4, 6, 2, 60, (100, 70))
        + roll(5, 4, 4, 80, (60, 100), (0, 5))
        + roll(5, 14, 2, 30, (90, 60))
        + roll(6, 12, 4, 60, (60, 108), (0, -9))
        + roll(7, 6, 2, 40, (70, 100))
        + roll(7, 8, 4, 30, (50, 112), (-4, 8))
    )
    snares = [(bar, 8, 124) for bar in range(8)]
    silence = [(7, step) for step in range(12, 16)]

    melody = (
        phrase(0, [(0, 2, 76), (3, 2, 77), (6, 2, 76), (10, 4, 71)])
        + phrase(1, [(0, 2, 79), (3, 2, 76), (6, 6, 77)])
        + phrase(2, [(0, 2, 77), (3, 2, 79), (6, 2, 77), (10, 4, 72)])
        + phrase(3, [(0, 2, 81), (3, 2, 77), (6, 6, 79)])
        + phrase(4, [(0, 2, 76), (3, 2, 77), (6, 2, 76), (10, 4, 71)])
        + phrase(5, [(0, 2, 79), (3, 2, 76), (6, 2, 77), (10, 2, 83)])
        + phrase(6, [(0, 2, 74), (3, 2, 76), (6, 2, 74), (10, 4, 69)])
        + phrase(7, [(0, 2, 77), (3, 2, 74), (6, 5, 76)])
    )
    counter = [
        note(bar, step, 0.5, pitch, velocity)
        for bar, pitches in ((2, (89, 84, 81)), (3, (89, 81, 84)), (6, (86, 81, 77)), (7, (86, 77, 81)))
        for step, pitch, velocity in zip((2, 5, 9), pitches, (100, 80, 90), strict=True)
    ]
    glitches = (
        hits("glitch-1", [(0, 12, 90), (2, 5, 80), (4, 12, 90), (6, 5, 80)])
        + hits("glitch-2", [(1, 14, 96), (5, 2, 84)])
        + hits("glitch-3", [(3, 4, 100), (5, 13, 80), (7, 2, 90)])
    )
    return Loop(
        "hard",
        "Hard Experimental Trap",
        170,
        8,
        {
            "kick": tuple(hits("kick", kicks)),
            "snare": tuple(hits("snare", snares) + hits("clap", snares) + hits("snare", [(5, 15, 84)])),
            "hats": tuple(
                pulse([0, 1], 2, rolls)
                + pulse([2], 1, rolls)
                + pulse([3], 2, rolls, holes=[(3, step) for step in range(0, 8, 2)])
                + pulse([4, 5], 2, rolls)
                + pulse([6], 1, rolls)
                + pulse([7], 2, rolls, holes=silence)
                + rolls
                + hits("open_hat", [(1, 2, 90), (5, 10, 96)])
            ),
            "808": tuple(lows),
            "pad": tuple(chords([(52, 59, 64, 67), (53, 60, 65, 69), (52, 59, 64, 67), (50, 57, 62, 65)])),
            "atmosphere": (note(0, 0, 128, 40, 100), note(0, 0, 128, 47, 70)),
            "melody": tuple(melody),
            "counter": tuple(counter),
            "texture": tuple(glitches),
        },
    )


LOOPS = {"dark": dark, "hard": hard}
