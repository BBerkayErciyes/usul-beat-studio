import random
from itertools import pairwise

import pytest
from beats import DARBUKA, ROMAN, beats, make_beat
from hypothesis import given, settings

from usul_worker.beat.groove import (
    Feel,
    GrooveError,
    RuleBasedGroove,
    StraightGroove,
    apply_groove,
    offset_limits,
)
from usul_worker.beat.model import Role, Track


class FakeModel:
    """Stands for a learned model that returns whatever it was told to."""

    name = "fake"

    def __init__(self, change):
        self.change = change

    def apply(self, pattern, amount, rng):
        return self.change(StraightGroove().apply(pattern, amount, rng))


@pytest.fixture
def straight():
    return make_beat(model="straight").pattern


def test_straight_changes_nothing(straight):
    assert all(event.offset == 0 for event in straight.events)
    assert apply_groove(StraightGroove(), straight, 1, random.Random(1)) == straight


@pytest.mark.parametrize("usul_id", [ROMAN, DARBUKA])
def test_rule_based_with_amount_0_changes_nothing(usul_id):
    pattern = make_beat(usul_id, model="straight").pattern
    assert apply_groove(RuleBasedGroove(), pattern, 0, random.Random(1)) == pattern


def test_rule_based_moves_notes_and_changes_velocity(straight):
    played = apply_groove(RuleBasedGroove(), straight, 1, random.Random(1))
    assert any(event.offset != 0 for event in played.events)
    assert [e.velocity for e in played.events] != [e.velocity for e in straight.events]


@settings(deadline=None, max_examples=200)
@given(beats(models=("rule-based",)))
def test_rule_based_offsets_are_bounded(beat):
    for event, limit in zip(beat.pattern.events, offset_limits(beat.pattern), strict=True):
        most = 6 if event.role is Role.ANCHOR else 18
        assert abs(event.offset) <= min(limit, most * beat.parameters.groove + 0.5)
        if event.track is Track.TRAP or event.grid_tick % beat.pattern.usul.bar_ticks == 0:
            assert event.offset == 0


@settings(deadline=None, max_examples=200)
@given(beats(models=("straight",)))
def test_the_largest_allowed_offsets_keep_the_order(beat):
    """The limit itself is safe, also when neighbours move towards each other."""
    slots = {}
    for event, limit in zip(beat.pattern.events, offset_limits(beat.pattern), strict=True):
        slots[event.grid_tick] = limit
    ticks = sorted(slots)
    for first, second in pairwise(ticks):
        assert first + slots[first] < second - slots[second]
    assert ticks[-1] + slots[ticks[-1]] < beat.pattern.total_ticks


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        (lambda feels: feels[:-1], "results for"),
        (lambda feels: [Feel(1, feels[0].velocity), *feels[1:]], "offset 1 at tick 0"),
        (lambda feels: [feels[0], Feel(5000, 90), *feels[2:]], "offset 5000"),
        (lambda feels: [feels[0], Feel(0.5, 90), *feels[2:]], r"offset 0\.5"),
        (lambda feels: [Feel(0, 128), *feels[1:]], "velocity 128"),
        (lambda feels: [Feel(0, 0), *feels[1:]], "velocity 0"),
        (lambda feels: [Feel(feel.offset, 80) for feel in feels], "not louder than their fillers"),
    ],
)
def test_a_model_cannot_break_the_pattern(straight, change, expected):
    with pytest.raises(GrooveError, match=expected):
        apply_groove(FakeModel(change), straight, 1, random.Random(1))
