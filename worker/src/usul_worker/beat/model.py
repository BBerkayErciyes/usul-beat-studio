"""Events, tempo, templates and parameters."""

import math
from dataclasses import dataclass
from enum import StrEnum
from fractions import Fraction

PPQ = 480
BARS = 8
GENERATOR_VERSION = "rule-v1"
MAX_SEED = 2**32 - 1


class ParameterError(ValueError):
    """The input is not valid. The message lists every problem."""


class TempoUnit(StrEnum):
    QUARTER = "quarter"
    EIGHTH = "eighth"

    @property
    def quarters(self) -> Fraction:
        return Fraction(1) if self is TempoUnit.QUARTER else Fraction(1, 2)


@dataclass(frozen=True, slots=True)
class Tempo:
    """Beats per minute together with the note value that is counted."""

    bpm: int
    unit: TempoUnit

    @property
    def quarter_bpm(self) -> Fraction:
        return self.bpm * self.unit.quarters

    @property
    def microseconds_per_quarter(self) -> int:
        """The value a MIDI file stores. Every duration is computed from it."""
        return round(60_000_000 / self.quarter_bpm)


class Track(StrEnum):
    DARBUKA = "darbuka"
    TRAP = "trap"


class Stroke(StrEnum):
    DUM = "dum"
    TEK = "tek"
    KA = "ka"
    KICK = "kick"
    SNARE = "snare"
    CLAP = "clap"
    CLOSED_HAT = "closed_hat"
    OPEN_HAT = "open_hat"


class Role(StrEnum):
    ANCHOR = "anchor"
    OPTIONAL = "optional"
    FILL = "fill"


@dataclass(frozen=True, slots=True)
class NoteEvent:
    """One stroke. It sounds at grid_tick + offset. Only a groove model sets the offset."""

    grid_tick: int
    track: Track
    stroke: Stroke
    role: Role
    velocity: int
    offset: int = 0

    @property
    def tick(self) -> int:
        return self.grid_tick + self.offset


@dataclass(frozen=True, slots=True)
class Anchor:
    step: int
    stroke: Stroke
    accent: bool


@dataclass(frozen=True, slots=True)
class OptionalStroke:
    step: int
    stroke: Stroke
    density: float


@dataclass(frozen=True, slots=True)
class Usul:
    """One bar of a validated template. See usul_worker.usul_template."""

    id: str
    name: str
    version: int
    verified_by_musician: bool
    meter: tuple[int, int]
    grouping: tuple[int, ...]
    steps: int
    min_tempo: Tempo
    max_tempo: Tempo
    anchors: tuple[Anchor, ...]
    optional: tuple[OptionalStroke, ...]
    short_fill: range
    big_fill: range

    @property
    def beat_ticks(self) -> int:
        return PPQ * 4 // self.meter[1]

    @property
    def bar_ticks(self) -> int:
        return self.meter[0] * self.beat_ticks

    @property
    def step_ticks(self) -> int:
        return self.bar_ticks // self.steps

    @property
    def group_ticks(self) -> tuple[range, ...]:
        """The tick range of every beat group inside a bar."""
        groups = []
        start = 0
        for beats in self.grouping:
            end = start + beats * self.beat_ticks
            groups.append(range(start, end))
            start = end
        return tuple(groups)

    @property
    def anchor_steps(self) -> frozenset[int]:
        return frozenset(anchor.step for anchor in self.anchors)

    def free_steps(self, zone: range) -> tuple[int, ...]:
        return tuple(step for step in zone if step not in self.anchor_steps)


@dataclass(frozen=True, slots=True)
class BeatParameters:
    usul_id: str
    tempo: Tempo
    seed: int
    density: float
    variation: float
    groove: float

    def __post_init__(self) -> None:
        problems = []
        if not _is_int(self.tempo.bpm) or self.tempo.bpm < 1:
            problems.append(f"tempo must be a positive whole number, got {self.tempo.bpm!r}")
        if not isinstance(self.tempo.unit, TempoUnit):
            problems.append(f"tempo unit must be 'quarter' or 'eighth', got {self.tempo.unit!r}")
        if not _is_int(self.seed) or not 0 <= self.seed <= MAX_SEED:
            problems.append(f"seed must be a whole number from 0 to {MAX_SEED}, got {self.seed!r}")
        for name in ("density", "variation", "groove"):
            value = getattr(self, name)
            number = isinstance(value, int | float) and not isinstance(value, bool)
            if not number or not math.isfinite(value) or not 0 <= value <= 1:
                problems.append(f"{name} must be a number from 0 to 1, got {value!r}")
        if problems:
            raise ParameterError("; ".join(problems))

    def check_against(self, usul: Usul) -> None:
        if self.usul_id != usul.id:
            raise ParameterError(f"parameters are for usul '{self.usul_id}', the template is '{usul.id}'")
        low, high = usul.min_tempo, usul.max_tempo
        if not low.quarter_bpm <= self.tempo.quarter_bpm <= high.quarter_bpm:
            in_unit = self.tempo.quarter_bpm / low.unit.quarters
            raise ParameterError(
                f"tempo {self.tempo.bpm} {self.tempo.unit} notes per minute equals {float(in_unit):g} "
                f"{low.unit} notes per minute. {usul.id} allows {low.bpm} to {high.bpm} {low.unit} notes "
                "per minute"
            )


@dataclass(frozen=True, slots=True)
class Pattern:
    """Whole bars of events, sorted by grid tick. A generated beat has eight."""

    usul: Usul
    tempo: Tempo
    events: tuple[NoteEvent, ...]
    bars: int = BARS

    @property
    def total_ticks(self) -> int:
        return self.bars * self.usul.bar_ticks

    @property
    def seconds(self) -> Fraction:
        return Fraction(self.total_ticks * self.tempo.microseconds_per_quarter, PPQ * 1_000_000)

    @property
    def tracks(self) -> tuple[Track, ...]:
        used = {event.track for event in self.events}
        return tuple(track for track in Track if track in used)


@dataclass(frozen=True, slots=True)
class Beat:
    parameters: BeatParameters
    groove_model: str
    pattern: Pattern
    generator_version: str = GENERATOR_VERSION


def sort_events(events: list[NoteEvent]) -> tuple[NoteEvent, ...]:
    tracks = list(Track)
    strokes = list(Stroke)
    return tuple(sorted(events, key=lambda e: (e.grid_tick, tracks.index(e.track), strokes.index(e.stroke))))


def _is_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)
