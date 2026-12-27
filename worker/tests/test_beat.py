"""Properties that every generated beat must have, and the parameters."""

import ast
import sys
from itertools import groupby, pairwise
from pathlib import Path

import pytest
from beats import DARBUKA, ROMAN, USULS, beats, make_beat
from hypothesis import given, settings
from hypothesis import strategies as st

import usul_worker.beat
from usul_worker.beat.groove import weak_group_starts
from usul_worker.beat.model import BARS, BeatParameters, ParameterError, Role, Stroke, Tempo, TempoUnit, Track
from usul_worker.beat.pattern import BIG_FILL_BAR, SHORT_FILL_BAR

checked = settings(deadline=None, max_examples=200)


def darbuka_bars(beat):
    """Darbuka events per bar, with ticks relative to the bar."""
    bar_ticks = beat.pattern.usul.bar_ticks
    bars = [[] for _ in range(BARS)]
    for event in beat.pattern.events:
        if event.track is Track.DARBUKA:
            bar, tick = divmod(event.grid_tick, bar_ticks)
            bars[bar].append((tick, event))
    return bars


def grid(bar):
    return [(tick, event.stroke) for tick, event in bar]


@checked
@given(beats())
def test_every_bar_starts_exactly_on_time(beat):
    usul = beat.pattern.usul
    dums = {event.tick for event in beat.pattern.events if event.stroke is Stroke.DUM}
    assert {bar * usul.bar_ticks for bar in range(BARS)} <= dums
    assert beat.pattern.total_ticks == 8 * usul.bar_ticks
    assert usul.bar_ticks == {"roman-9-8-2223": 9 * 240, "darbuka-4-4-maqsum": 4 * 480}[usul.id]


@checked
@given(beats())
def test_anchors_are_in_every_bar(beat):
    usul = beat.pattern.usul
    expected = [(anchor.step * usul.step_ticks, anchor.stroke) for anchor in usul.anchors]
    for bar in darbuka_bars(beat):
        assert [(tick, event.stroke) for tick, event in bar if event.role is Role.ANCHOR] == expected


@checked
@given(beats(usul_ids=(ROMAN,)))
def test_roman_keeps_the_grouping_2223(beat):
    """Each group starts with its loudest stroke, on counts 1, 3, 5 and 7 of nine eighth notes."""
    for bar in darbuka_bars(beat):
        for start, end in ((0, 480), (480, 960), (960, 1440), (1440, 2160)):
            group = {tick: event for tick, event in bar if start <= tick < end}
            fillers = [event.velocity for event in group.values() if event.role is not Role.ANCHOR]
            assert group[start].role is Role.ANCHOR
            assert group[start].velocity > max(fillers, default=0)


@checked
@given(beats())
def test_events_stay_inside_and_in_order(beat):
    pattern = beat.pattern
    assert weak_group_starts(pattern) == []
    for event in pattern.events:
        assert type(event.tick) is int
        assert 0 <= event.tick < pattern.total_ticks
        assert event.tick // pattern.usul.bar_ticks == event.grid_tick // pattern.usul.bar_ticks
        assert 1 <= event.velocity <= 127
    slots = groupby(pattern.events, lambda event: event.grid_tick)
    played = [[event.tick for event in events] for _, events in slots]
    for earlier, later in pairwise(played):
        assert max(earlier) < min(later)


@checked
@given(beats())
def test_the_big_fill_is_bigger(beat):
    counts = [sum(event.role is Role.FILL for _, event in bar) for bar in darbuka_bars(beat)]
    assert counts[BIG_FILL_BAR] > counts[SHORT_FILL_BAR] >= 1
    assert sum(counts) == counts[BIG_FILL_BAR] + counts[SHORT_FILL_BAR]


@pytest.mark.parametrize("usul_id", USULS)
def test_100_seeds_keep_the_meter(usul_id):
    """The automated part of the phase 1 exit criterion. The templates still need a musician."""
    for seed in range(100):
        beat = make_beat(usul_id, seed=seed)
        assert weak_group_starts(beat.pattern) == []
        assert all(len(bar) >= len(beat.pattern.usul.anchors) for bar in darbuka_bars(beat))


@given(st.sampled_from(list(USULS)), st.integers(0, 1000))
def test_density_limits(usul_id, seed):
    usul = USULS[usul_id]
    empty = darbuka_bars(make_beat(usul_id, seed=seed, density=0))[0]
    full = darbuka_bars(make_beat(usul_id, seed=seed, density=1))[0]
    assert len(empty) == len(usul.anchors)
    assert len(full) == len(usul.anchors) + len(usul.optional)


@given(st.sampled_from(list(USULS)), st.integers(0, 1000), st.floats(0, 1))
def test_without_variation_the_phrase_repeats(usul_id, seed, density):
    bars = darbuka_bars(make_beat(usul_id, seed=seed, density=density, variation=0))
    assert all(grid(bars[bar]) == grid(bars[0]) for bar in (1, 2, 4, 5, 6))


def test_variation_changes_bars():
    bars = darbuka_bars(make_beat(variation=1))
    assert any(grid(bars[bar]) != grid(bars[0]) for bar in (1, 2, 5, 6))


@pytest.mark.parametrize("usul_id", USULS)
def test_same_input_same_beat_other_seed_other_beat(usul_id):
    assert make_beat(usul_id, seed=7) == make_beat(usul_id, seed=7)
    patterns = {make_beat(usul_id, seed=seed).pattern.events for seed in range(100)}
    assert len(patterns) == 100


@pytest.mark.parametrize("usul_id", USULS)
def test_seeds_change_the_notes_and_not_only_the_feel(usul_id):
    beats = [make_beat(usul_id, seed=seed, model="straight") for seed in range(50)]
    assert len({beat.pattern.events for beat in beats}) > 40


@pytest.mark.parametrize(
    ("bpm", "unit", "usul_id", "seconds"),
    [
        (120, "quarter", ROMAN, 18),  # 8 bars x 4.5 quarter notes x 0.5 s
        (120, "eighth", ROMAN, 36),  # 8 bars x 9 eighth notes x 0.5 s
        (240, "eighth", ROMAN, 18),
        (120, "quarter", DARBUKA, 16),
        (240, "eighth", DARBUKA, 16),
    ],
)
def test_tempo_unit_gives_the_right_duration(bpm, unit, usul_id, seconds):
    assert make_beat(usul_id, bpm=bpm, unit=unit).pattern.seconds == seconds


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ({"seed": -1}, "seed must be"),
        ({"seed": 2**32}, "seed must be"),
        ({"seed": 1.5}, "seed must be"),
        ({"seed": True}, "seed must be"),
        ({"density": 1.01}, "density must be"),
        ({"variation": -0.1}, "variation must be"),
        ({"groove": float("nan")}, "groove must be"),
        ({"groove": "0.5"}, "groove must be"),
        ({"tempo": Tempo(0, TempoUnit.QUARTER)}, "tempo must be"),
        ({"tempo": Tempo(110.5, TempoUnit.QUARTER)}, "tempo must be"),
        ({"tempo": Tempo(110, "half")}, "tempo unit must be"),
    ],
)
def test_wrong_parameters_are_reported(change, expected):
    valid = {
        "usul_id": ROMAN,
        "tempo": Tempo(110, TempoUnit.QUARTER),
        "seed": 1,
        "density": 0.5,
        "variation": 0.5,
        "groove": 0.5,
    }
    BeatParameters(**valid)
    with pytest.raises(ParameterError, match=expected):
        BeatParameters(**(valid | change))


def test_all_problems_are_reported_together():
    with pytest.raises(ParameterError, match=r"seed.*density.*groove"):
        make_beat(seed=-1, density=2, groove=2)


def test_tempo_in_the_wrong_unit_is_explained():
    message = r"110 eighth notes per minute equals 55 quarter notes per minute.*60 to 160 quarter"
    with pytest.raises(ParameterError, match=message):
        make_beat(bpm=110, unit="eighth")


def test_the_domain_core_uses_only_the_standard_library():
    for path in Path(usul_worker.beat.__file__).parent.glob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            names = []
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module]
            for name in names:
                root = name.split(".")[0]
                assert name.startswith("usul_worker.beat") or root in sys.stdlib_module_names, path.name
                assert root not in {"os", "io", "pathlib", "subprocess", "socket"}, path.name
