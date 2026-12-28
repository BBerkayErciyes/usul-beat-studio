"""The reduction of the dataset to 16 steps and the voices of the kit."""

from collections import Counter

from usul_worker.beat.learned import STEPS, VOICES
from usul_worker.beat.model import Stroke

from usul_ml.groove_data import quantize

KICK, SNARE, CLOSED, OPEN = (
    VOICES.index(stroke) for stroke in (Stroke.KICK, Stroke.SNARE, Stroke.CLOSED_HAT, Stroke.OPEN_HAT)
)


def test_notes_become_the_voices_of_the_kit():
    lost = Counter()
    notes = [(0, 36, 100), (0, 51, 70), (480, 40, 90), (480, 45, 80), (960, 26, 60), (960, 44, 40)]
    steps = quantize(notes, lost)
    assert len(steps) == STEPS
    assert steps[0][KICK] == (100, 0)
    assert steps[0][CLOSED] == (70, 0)  # The ride keeps the time, so it becomes the closed hat.
    assert steps[4][SNARE] == (90, 0)
    assert steps[8][OPEN] == (60, 0)
    assert lost == {"hits": 6, "toms": 1, "pedal hi-hat": 1}


def test_a_hit_belongs_to_the_nearest_step_and_keeps_its_distance():
    steps = quantize([(120 - 25, 36, 90), (240 + 59, 38, 80), (360 - 60, 42, 50)], Counter())
    assert steps[1][KICK] == (90, -25)
    assert steps[2][SNARE] == (80, 59)
    assert steps[3][CLOSED] == (50, -59)  # Exactly between two steps, limited like an edited beat.


def test_of_two_hits_on_a_step_the_louder_one_stays():
    lost = Counter()
    steps = quantize([(0, 42, 40), (30, 22, 90)], lost)
    assert steps[0][CLOSED] == (90, 30)
    assert lost["second hit of a voice on a step"] == 1


def test_a_stroke_on_the_next_downbeat_adds_no_bar():
    lost = Counter()
    assert len(quantize([(0, 36, 90), (1920, 49, 90)], Counter())) == STEPS
    assert len(quantize([(0, 36, 90), (1915, 36, 90)], lost)) == STEPS
    assert lost["after the last bar"] == 1
    assert len(quantize([(0, 36, 90), (1920, 36, 90), (2040, 38, 90)], Counter())) == 2 * STEPS
