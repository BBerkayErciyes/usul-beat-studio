"""Groove models: timing and velocity. A model cannot add, remove or reorder notes."""

from dataclasses import dataclass, replace
from random import Random
from typing import Protocol

from usul_worker.beat.chance import spread
from usul_worker.beat.model import Pattern, Role, Stroke, Track


class GrooveError(RuntimeError):
    """A groove model returned a result that would damage the pattern."""


@dataclass(frozen=True, slots=True)
class Feel:
    """What a model decides for one event."""

    offset: int
    velocity: int


class GrooveModel(Protocol):
    @property
    def name(self) -> str: ...

    def apply(self, pattern: Pattern, amount: float, rng: Random) -> list[Feel]:
        """Return one Feel per event, in the order of pattern.events."""
        ...


class StraightGroove:
    name = "straight"

    def apply(self, pattern: Pattern, amount: float, rng: Random) -> list[Feel]:
        return [Feel(event.offset, event.velocity) for event in pattern.events]


class RuleBasedGroove:
    """Bounded random timing for the darbuka, accent based velocity for everything."""

    name = "rule-based"

    ANCHOR_TICKS = 6
    STROKE_TICKS = 12
    KA_DELAY_TICKS = 6

    def apply(self, pattern: Pattern, amount: float, rng: Random) -> list[Feel]:
        feels = []
        for event, limit in zip(pattern.events, offset_limits(pattern), strict=True):
            anchor = event.role is Role.ANCHOR
            # Both draws happen for every event, so the sequence does not depend on the branch below.
            timing, dynamics = spread(rng, 1), spread(rng, 1)

            offset = 0
            if event.track is Track.DARBUKA:
                ticks = timing * (self.ANCHOR_TICKS if anchor else self.STROKE_TICKS)
                if event.stroke is Stroke.KA:
                    ticks += self.KA_DELAY_TICKS
                offset = max(-limit, min(limit, round(ticks * amount)))

            if anchor:
                change, low, high = 4 + dynamics * 8, 90, 127
            elif event.track is Track.DARBUKA:
                change, low, high = dynamics * 14 - (6 if event.stroke is Stroke.KA else 0), 25, 88
            elif event.stroke is Stroke.KICK:
                change, low, high = dynamics * 8, 70, 110
            else:
                change, low, high = dynamics * 12, 20, 80
            feels.append(Feel(offset, max(low, min(high, event.velocity + round(change * amount)))))
        return feels


GROOVE_MODELS: dict[str, GrooveModel] = {model.name: model for model in (StraightGroove(), RuleBasedGroove())}


def offset_limits(pattern: Pattern) -> list[int]:
    """The largest offset of every event that can never change the order of the grid.

    Two neighbours may each use less than half of the distance between them. The first beat of a bar does
    not move.
    """
    ticks = sorted({event.grid_tick for event in pattern.events})
    limits = {}
    for index, tick in enumerate(ticks):
        previous = ticks[index - 1] if index else ticks[-1] - pattern.total_ticks
        following = ticks[index + 1] if index + 1 < len(ticks) else pattern.total_ticks
        on_downbeat = tick % pattern.usul.bar_ticks == 0
        limits[tick] = 0 if on_downbeat else (min(tick - previous, following - tick) - 1) // 2
    return [limits[event.grid_tick] for event in pattern.events]


def apply_groove(model: GrooveModel, pattern: Pattern, amount: float, rng: Random) -> Pattern:
    """Run a model and refuse a result that breaks the meter. This also guards learned models."""
    feels = model.apply(pattern, amount, rng)
    if len(feels) != len(pattern.events):
        raise GrooveError(f"{model.name}: {len(feels)} results for {len(pattern.events)} events")

    for event, feel, limit in zip(pattern.events, feels, offset_limits(pattern), strict=True):
        if type(feel.offset) is not int or abs(feel.offset) > limit:
            raise GrooveError(
                f"{model.name}: offset {feel.offset} at tick {event.grid_tick}, the limit is {limit}"
            )
        if type(feel.velocity) is not int or not 1 <= feel.velocity <= 127:
            raise GrooveError(f"{model.name}: velocity {feel.velocity} at tick {event.grid_tick}")

    played = replace(
        pattern,
        events=tuple(
            replace(event, offset=feel.offset, velocity=feel.velocity)
            for event, feel in zip(pattern.events, feels, strict=True)
        ),
    )
    quiet = weak_group_starts(played)
    if quiet:
        raise GrooveError(f"{model.name}: group starts at ticks {quiet} are not louder than their fillers")
    return played


def weak_group_starts(pattern: Pattern) -> list[int]:
    """Ticks of group starts that a filler in the same group matches or covers."""
    usul = pattern.usul
    weak = []
    for bar_start in range(0, pattern.total_ticks, usul.bar_ticks):
        for group in usul.group_ticks:
            start = bar_start + group.start
            members = [
                event
                for event in pattern.events
                if event.track is Track.DARBUKA and start <= event.grid_tick < bar_start + group.stop
            ]
            anchor = max((e.velocity for e in members if e.grid_tick == start), default=0)
            filler = max((e.velocity for e in members if e.role is not Role.ANCHOR), default=0)
            if anchor <= filler:
                weak.append(start)
    return weak
