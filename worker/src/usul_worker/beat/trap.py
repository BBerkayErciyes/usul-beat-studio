"""The trap layer for 4/4. It is written around the finished darbuka part and leaves room for it."""

from random import Random

from usul_worker.beat.chance import chance, pick
from usul_worker.beat.model import BARS, PPQ, BeatParameters, NoteEvent, Role, Stroke, Track, Usul
from usul_worker.beat.pattern import BIG_FILL_BAR, SHORT_FILL_BAR, VARIED_BARS

STEP = PPQ // 4
STEPS = 16
BACKBEAT_STEP = 8
EXTRA_KICK_STEPS = (3, 7, 10, 11, 14)
MAX_EXTRA_KICKS = 2
ROLL_BARS = (0, 1, 2, 4, 5, 6)

KICK_VELOCITY = 108
EXTRA_KICK_VELOCITY = 96
BACKBEAT_VELOCITY = 104
HAT_VELOCITIES = (62, 50)
ROLL_VELOCITIES = (40, 64)


def has_trap_layer(usul: Usul) -> bool:
    return usul.meter == (4, 4)


def generate_trap(
    usul: Usul, darbuka: list[NoteEvent], parameters: BeatParameters, rng: Random
) -> list[NoteEvent]:
    backbeat = pick(rng, (Stroke.SNARE, Stroke.CLAP))
    main_kicks = _extra_kicks(parameters.density, rng)
    roll_bars = [bar for bar in ROLL_BARS if chance(rng, 0.2 + 0.5 * parameters.density)]
    if not roll_bars:
        roll_bars = [pick(rng, ROLL_BARS)]

    events = []
    for bar in range(BARS):
        start = bar * usul.bar_ticks
        silent = _silent_steps(darbuka, start)
        fill = _fill_steps(usul, bar)

        events.append(_event(start, Stroke.KICK, Role.ANCHOR, KICK_VELOCITY))
        events.append(_event(start + BACKBEAT_STEP * STEP, backbeat, Role.ANCHOR, BACKBEAT_VELOCITY))

        redraw = bar in VARIED_BARS and chance(rng, parameters.variation)
        kicks = _extra_kicks(parameters.density, rng) if redraw else main_kicks
        events += [
            _event(start + step * STEP, Stroke.KICK, Role.OPTIONAL, EXTRA_KICK_VELOCITY)
            for step in kicks
            if step in silent and step not in fill
        ]

        roll = _roll_steps(silent, rng) if bar in roll_bars else ()
        events += _hats(start, fill, roll)
        if roll:
            events += _roll(start + roll[0] * STEP, len(roll), rng)
    return events


def _extra_kicks(density: float, rng: Random) -> tuple[int, ...]:
    chosen = [step for step in EXTRA_KICK_STEPS if chance(rng, 0.6 * density)]
    while len(chosen) > MAX_EXTRA_KICKS:
        chosen.remove(pick(rng, chosen))
    return tuple(chosen)


def _silent_steps(darbuka: list[NoteEvent], start: int) -> tuple[int, ...]:
    used = {(event.grid_tick - start) // STEP for event in darbuka}
    return tuple(step for step in range(STEPS) if step not in used)


def _fill_steps(usul: Usul, bar: int) -> range:
    """Trap steps that belong to a darbuka fill."""
    zone = {SHORT_FILL_BAR: usul.short_fill, BIG_FILL_BAR: usul.big_fill}.get(bar, range(0))
    return range(zone.start * usul.step_ticks // STEP, -(-zone.stop * usul.step_ticks // STEP))


def _roll_steps(silent: tuple[int, ...], rng: Random) -> tuple[int, ...]:
    """One or two neighbouring steps without darbuka strokes. Two are preferred."""
    pairs = [(step, step + 1) for step in silent if step + 1 in silent]
    singles = [(step,) for step in silent]
    options = pairs or singles
    return pick(rng, options) if options else ()


def _hats(start: int, fill: range, roll: tuple[int, ...]) -> list[NoteEvent]:
    return [
        _event(
            start + step * STEP, Stroke.CLOSED_HAT, Role.OPTIONAL, HAT_VELOCITIES[0 if step % 4 == 0 else 1]
        )
        for step in range(0, STEPS, 2)
        if step not in fill and step not in roll
    ]


def _roll(tick: int, steps: int, rng: Random) -> list[NoteEvent]:
    """32nd notes, or 16th triplets when there are two steps. May end on an open hat."""
    hits = pick(rng, (3, 4)) if steps == 2 else 2
    spacing = steps * STEP // hits
    low, high = ROLL_VELOCITIES
    last = Stroke.OPEN_HAT if steps == 2 and chance(rng, 0.3) else Stroke.CLOSED_HAT
    return [
        _event(
            tick + index * spacing,
            last if index == hits - 1 else Stroke.CLOSED_HAT,
            Role.FILL,
            low + round((high - low) * index / (hits - 1)),
        )
        for index in range(hits)
    ]


def _event(tick: int, stroke: Stroke, role: Role, velocity: int) -> NoteEvent:
    return NoteEvent(tick, Track.TRAP, stroke, role, velocity)
