"""The hand-written 8 bar loops of the sound test: one dark, three hard directions.

Written for this project from scale degrees. Nothing is transcribed. Bars and steps count from 0 here, a step
is a 16th note and each bar has 16.
"""

from collections.abc import Iterable
from dataclasses import replace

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
        phrase(0, [(8, 8, 80)])
        + phrase(1, [(10, 3, 79), (13, 3, 77)])
        + phrase(2, [(8, 8, 77)])
        + phrase(3, [(10, 2, 77), (12, 4, 80)])
        + phrase(4, [(8, 8, 77)])
        + phrase(5, [(10, 2, 77), (12, 4, 80)])
        + phrase(6, [(8, 8, 79)])
        + phrase(7, [(12, 4, 79)])
    )
    plucked = [
        note(bar, step, 2, pitch, velocity)
        for bar in range(8)
        for step, pitch, velocity in zip(
            (2, 5, 10, 13),
            ((65, 72, 68, 67), (61, 68, 65, 72), (65, 73, 70, 68), (64, 72, 67, 64))[bar // 2],
            (96, 72, 88, 68),
            strict=True,
        )
    ]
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
            "octave": tuple(replace(each, pitch=each.pitch - 12) for each in melody),
            "pluck": tuple(plucked),
        },
    )


# Hard Experimental Trap: three directions, all at 170 with the snare on beat 3. Sparse, low, drums and 808 in
# front. Bars are given in pairs.


def _eight(even: list[tuple[int, int]], odd: list[tuple[int, int]]) -> list[tuple[int, int, int]]:
    """(bar, step, velocity) for eight bars from the (step, velocity) of an even and of an odd bar."""
    return [(bar, step, velocity) for bar in range(8) for step, velocity in (odd if bar % 2 else even)]


def _backbeat() -> list[Note]:
    places = [(bar, 8, 124) for bar in range(8)]
    return hits("snare", places) + hits("clap", places)


def hard_weight() -> Loop:
    """F sharp phrygian. Long sliding 808, a two note brass motif every other bar, bowed metal in the gaps."""
    lows, motif, groans = [], [], []
    for pair, (root, above, stab, next_stab) in enumerate(
        ((30, 31, 54, 55), (30, 31, 54, 55), (38, 31, 50, 55), (31, 30, 55, 54))
    ):
        first, second = 2 * pair, 2 * pair + 1
        lows += [note(first, 0, 10, root, 124), note(first, 10, 6, above, 112, slide=True)]
        lows += [note(second, 0, 7, root, 124), note(second, 7, 4, root + 12, 108, slide=True)]
        lows += [note(second, 11, 5, root, 112, slide=True)]
        motif += phrase(first, [(0, 3, stab), (3, 3, stab), (6, 9, next_stab)])
        groans += [note(second, 3, 13, (49, 50, 45, 50)[pair], 100)]
    rolls = (
        roll(1, 12, 4, 80, (60, 104))
        + roll(3, 8, 2, 40, (100, 60), (0, -6))
        + roll(3, 12, 4, 40, (60, 108), (-4, 3))
        + roll(5, 12, 4, 80, (64, 100))
        + roll(7, 4, 4, 40, (50, 110), (0, -9))
    )
    quarters = [(bar, step) for bar in range(4) for step in (2, 6, 10, 14)]
    return Loop(
        "hard-a",
        "Hard A: weight",
        170,
        8,
        {
            "kick": tuple(hits("kick", _eight([(0, 127), (10, 116)], [(0, 124), (7, 104), (11, 118)]))),
            "snare": tuple(_backbeat()),
            "hats": tuple(pulse(range(4), 4, rolls, holes=quarters) + pulse(range(4, 8), 2, rolls) + rolls),
            "808": tuple(lows),
            "atmosphere": (note(0, 0, 128, 42, 100),),
            "brass": tuple(motif),
            "groan": tuple(groans),
        },
    )


def hard_machine() -> Loop:
    """B phrygian. A broken kick, a clipped and clipped-off 808, struck metal, a low string cluster."""
    lows = []
    for bar in range(8):
        root = (35, 35, 33, 36)[bar // 2]
        if bar % 2:
            lows += [note(bar, 0, 3, root, 124), note(bar, 6, 5, root, 112)]
            lows += [note(bar, 11, 3, root + 12, 112, slide=True), note(bar, 14, 2, root + 1, 118)]
        else:
            lows += [note(bar, 0, 2, root, 124), note(bar, 3, 2, root, 112), note(bar, 10, 1, root + 1, 112)]
            lows += [note(bar, 11, 4, root, 120, slide=True)]
    ticks = []
    for bar in range(8):
        steps = (0, 1, 2, 6, 7, 10, 12, 13, 14) if bar % 2 == 0 else (0, 2, 3, 6, 10, 11)
        ticks += [(bar, step, 108 if step % 4 == 0 else 72) for step in steps]
    rolls = (
        roll(1, 12, 4, 40, (112, 60)) + roll(3, 14, 2, 30, (60, 104), (0, -7)) + roll(5, 4, 3, 80, (70, 108))
    )
    busy = [(each.tick, each.tick + each.length) for each in rolls]
    ticks = [n for n in hits("closed_hat", ticks) if not any(start <= n.tick < end for start, end in busy)]
    motif = (
        [note(0, 0, 32, pitch, 108) for pitch in (47, 48)]
        + phrase(2, [(0, 6, 48), (6, 10, 47)])
        + phrase(3, [(0, 14, 45)])
        + [note(4, 0, 32, pitch, 108) for pitch in (45, 46)]
        + phrase(6, [(0, 6, 48), (6, 10, 47)])
        + phrase(7, [(0, 10, 53)])
    )
    clanks = [(0, 4, 90), (1, 13, 100), (2, 4, 90), (3, 5, 80), (3, 13, 104), (4, 4, 90), (5, 13, 100)]
    clanks += [(6, 4, 90), (6, 15, 70), (7, 13, 110)]
    return Loop(
        "hard-b",
        "Hard B: machine",
        170,
        8,
        {
            "kick": tuple(
                hits(
                    "kick", _eight([(0, 127), (3, 106), (10, 100), (11, 120)], [(0, 127), (6, 112), (14, 96)])
                )
            ),
            "snare": tuple(hits("snare", [(bar, 8, 127) for bar in range(8)])),
            "hats": tuple(ticks + rolls),
            "percussion": tuple(hits("clank", clanks)),
            "808": tuple(lows),
            "strings": tuple(motif),
            "growl": (note(2, 8, 24, 35, 100), note(6, 8, 24, 35, 112)),
        },
    )


def hard_void() -> Loop:
    """C sharp phrygian. Almost empty: one kick, long 808 notes, low piano, a dark choir far behind."""
    lows, keys = [], []
    for pair, root in enumerate((37, 37, 33, 35)):
        first, second = 2 * pair, 2 * pair + 1
        lows += [note(first, 0, 15, root, 124)]
        lows += [note(second, 0, 11, root, 116), note(second, 11, 5, root + 1, 112, slide=True)]
    for bar in (0, 4):
        keys += phrase(bar, [(0, 6, 56), (6, 4, 52), (10, 6, 50)], 112)
        keys += phrase(bar + 2, [(0, 16, 49)], 104)
    rolls = (
        roll(1, 6, 2, 30, (48, 96))
        + roll(3, 12, 4, 60, (50, 108), (-5, 4))
        + roll(5, 6, 2, 30, (96, 44), (0, -8))
        + roll(7, 10, 6, 40, (40, 104), (0, 7))
    )
    soft = [(bar, step, 70 if step % 4 else 92) for bar in (2, 3, 4, 6) for step in (0, 4, 8, 12, 14)]
    busy = [(each.tick, each.tick + each.length) for each in rolls]
    soft_hats = [n for n in hits("closed_hat", soft) if not any(start <= n.tick < end for start, end in busy)]
    return Loop(
        "hard-c",
        "Hard C: void",
        170,
        8,
        {
            "kick": tuple(hits("kick", _eight([(0, 127)], [(0, 118), (11, 110)]))),
            "snare": tuple(hits("snare", [(bar, 8, 120) for bar in range(8)])),
            "hats": tuple(soft_hats + rolls),
            "808": tuple(lows),
            "piano": tuple(keys),
            "choir": tuple(note(0, 0, 128, pitch, 100) for pitch in (49, 56)),
        },
    )


LOOPS = {"dark": dark, "hard-a": hard_weight, "hard-b": hard_machine, "hard-c": hard_void}
