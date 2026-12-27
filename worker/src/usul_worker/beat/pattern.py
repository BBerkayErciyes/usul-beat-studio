"""The darbuka part: main phrase, variations and fills. Everything is on the grid."""

from random import Random

from usul_worker.beat.chance import chance, pick, spread
from usul_worker.beat.model import BARS, BeatParameters, NoteEvent, OptionalStroke, Role, Stroke, Track, Usul

SHORT_FILL_BAR = 3
BIG_FILL_BAR = 7
VARIED_BARS = (1, 2, 5, 6)

ACCENT_VELOCITY = 110
ANCHOR_VELOCITY = 98
OPTIONAL_VELOCITY = 62
FILL_VELOCITIES = (62, 84)

THRESHOLD_SPREAD = 0.15
TOGGLE_CHANCE = 0.5
FILL_DUM_CHANCE = 0.3
FILL_ROLL_CHANCE = 0.5


def generate_darbuka(usul: Usul, parameters: BeatParameters, rng: Random) -> list[NoteEvent]:
    main = _main_phrase(usul, parameters.density, rng)
    events = []
    for bar in range(BARS):
        strokes = _vary(usul, main, parameters.variation, rng) if bar in VARIED_BARS else main
        fill: list[NoteEvent] = []
        if bar == SHORT_FILL_BAR:
            strokes = [stroke for stroke in strokes if stroke.step not in usul.short_fill]
            fill = _short_fill(usul, rng)
        elif bar == BIG_FILL_BAR:
            strokes = [stroke for stroke in strokes if stroke.step not in usul.big_fill]
            fill = _big_fill(usul, rng)

        fillers = [
            _event(stroke.step * usul.step_ticks, stroke.stroke, Role.OPTIONAL, OPTIONAL_VELOCITY)
            for stroke in strokes
        ]
        events += anchor_events(usul, bar)
        events += [_move(event, bar * usul.bar_ticks) for event in fillers + fill]
    return events


def anchor_events(usul: Usul, bar: int) -> list[NoteEvent]:
    """The strokes that every bar has."""
    return [
        _event(
            bar * usul.bar_ticks + anchor.step * usul.step_ticks,
            anchor.stroke,
            Role.ANCHOR,
            ACCENT_VELOCITY if anchor.accent else ANCHOR_VELOCITY,
        )
        for anchor in usul.anchors
    ]


def _main_phrase(usul: Usul, density: float, rng: Random) -> list[OptionalStroke]:
    """At density 0 nothing passes, because thresholds stay above 0. At 1 everything does."""
    chosen = []
    for stroke in usul.optional:
        threshold = min(1.0, max(0.01, stroke.density + spread(rng, THRESHOLD_SPREAD)))
        if density >= threshold:
            chosen.append(stroke)
    return chosen


def _vary(usul: Usul, main: list[OptionalStroke], variation: float, rng: Random) -> list[OptionalStroke]:
    varied = []
    for stroke in usul.optional:
        toggle = chance(rng, variation * TOGGLE_CHANCE)
        if (stroke in main) != toggle:
            varied.append(stroke)
    return varied


def _short_fill(usul: Usul, rng: Random) -> list[NoteEvent]:
    """All free steps of the zone. Sometimes the last one becomes two 32nd notes."""
    steps = usul.free_steps(usul.short_fill)
    split = steps[-1:] if chance(rng, FILL_ROLL_CHANCE) else ()
    return _run(usul, steps, split, {})


def _big_fill(usul: Usul, rng: Random) -> list[NoteEvent]:
    """Most free steps of the zone, some as dum. Sometimes it ends in a 32nd note roll."""
    steps = list(usul.free_steps(usul.big_fill))
    for _ in range(int(rng.random() * (len(steps) // 4 + 1))):
        steps.remove(pick(rng, steps[:-2]))
    split = tuple(steps[-2:]) if chance(rng, FILL_ROLL_CHANCE) else ()
    dums = {
        step: Stroke.DUM
        for step in steps
        if step % 2 == 0 and step not in split and chance(rng, FILL_DUM_CHANCE)
    }
    return _run(usul, tuple(steps), split, dums)


def _run(
    usul: Usul, steps: tuple[int, ...], split: tuple[int, ...], replaced: dict[int, Stroke]
) -> list[NoteEvent]:
    """Alternating hands: tek on even steps, ka on odd ones. The velocity rises to the end."""
    hits = []
    for step in steps:
        tick = step * usul.step_ticks
        if step in split:
            hits += [(tick, Stroke.TEK), (tick + usul.step_ticks // 2, Stroke.KA)]
        else:
            hits.append((tick, replaced.get(step, Stroke.TEK if step % 2 == 0 else Stroke.KA)))
    low, high = FILL_VELOCITIES
    last = max(1, len(hits) - 1)
    return [
        _event(tick, stroke, Role.FILL, low + round((high - low) * index / last))
        for index, (tick, stroke) in enumerate(hits)
    ]


def _event(tick: int, stroke: Stroke, role: Role, velocity: int) -> NoteEvent:
    return NoteEvent(tick, Track.DARBUKA, stroke, role, velocity)


def _move(event: NoteEvent, ticks: int) -> NoteEvent:
    return NoteEvent(event.grid_tick + ticks, event.track, event.stroke, event.role, event.velocity)
