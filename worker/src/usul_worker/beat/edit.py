"""Checks a list of events that a person has edited. The backend checks the same rules first."""

from usul_worker.beat.model import (
    DARBUKA,
    PPQ,
    Beat,
    BeatParameters,
    LearnedDrums,
    Mix,
    MixPreset,
    NoteEvent,
    ParameterError,
    Pattern,
    Stroke,
    Track,
    Usul,
    sort_events,
)
from usul_worker.beat.trap import has_trap_layer

MAX_EVENTS = 1024
GRID = 20  # The largest distance that fits 16th notes and the 32nd and triplet rolls of the trap layer.
MAX_OFFSET = PPQ // 8 - 1  # Less than half of a 16th note, so every stroke belongs to one step.
MIN_DISTANCE = 2  # A MIDI note needs an end before the next one of the same pitch.


def track_of(stroke: Stroke) -> Track:
    return Track.DARBUKA if stroke in DARBUKA else Track.TRAP


def edited_beat(
    usul: Usul,
    parameters: BeatParameters,
    groove_model: str,
    events: list[NoteEvent],
    mix: Mix,
    parent_job_id: str,
    preset: MixPreset | None = None,
    drums: LearnedDrums | None = None,
) -> Beat:
    """The beat with exactly these events. Raises ParameterError if one breaks the rules."""
    parameters.check_against(usul)
    pattern = Pattern(usul, parameters.tempo, sort_events(events))
    if drums and not has_trap_layer(usul):
        raise ParameterError(f"{usul.id} has no drum kit")
    if problem := _problem(pattern, mix):
        raise ParameterError(problem)
    return Beat(
        parameters,
        groove_model,
        pattern,
        mix=mix,
        parent_job_id=parent_job_id,
        preset=preset,
        drums=drums,
    )


def _problem(pattern: Pattern, mix: Mix) -> str | None:
    if not 1 <= len(pattern.events) <= MAX_EVENTS:
        return f"a beat has 1 to {MAX_EVENTS} events, got {len(pattern.events)}"
    if all(mix.of(event.stroke).muted for event in pattern.events):
        return "every instrument is muted"

    if len({(event.grid_tick, event.stroke) for event in pattern.events}) != len(pattern.events):
        return "a stroke is twice at the same grid place"

    places: dict[Stroke, list[int]] = {}
    for event in pattern.events:
        if not 0 <= event.grid_tick < pattern.total_ticks or event.grid_tick % GRID:
            return f"there is no place at tick {event.grid_tick}"
        if abs(event.offset) > MAX_OFFSET:
            return f"offset {event.offset} at tick {event.grid_tick}, the limit is {MAX_OFFSET}"
        if not 1 <= event.velocity <= 127:
            return f"velocity {event.velocity} at tick {event.grid_tick}"
        if event.track is Track.TRAP and not has_trap_layer(pattern.usul):
            return f"{pattern.usul.id} has no {event.stroke}"
        places.setdefault(event.stroke, []).append(pattern.position(event))

    for stroke, ticks in places.items():
        ticks.sort()
        following = [*ticks[1:], ticks[0] + pattern.total_ticks]
        if any(after - tick < MIN_DISTANCE for tick, after in zip(ticks, following, strict=True)):
            return f"two hits of {stroke} are less than {MIN_DISTANCE} ticks apart"
    return None
