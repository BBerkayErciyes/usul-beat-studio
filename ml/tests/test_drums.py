"""The data mapping, and that training and the product read the same input and compute the same."""

from collections import Counter
from random import Random
from types import SimpleNamespace

import numpy as np
import pytest
from usul_worker.beat.learned import ONE, SILENCE, STEPS, VOICES, Sampling, drum_model, features
from usul_worker.beat.model import Stroke

from usul_ml.evaluate import TrainingBars, likelihood, per_step
from usul_ml.frequency import Counts
from usul_ml.groove_data import Performance, quantize
from usul_ml.sequences import WINDOW, windows_of

KICK = VOICES.index(Stroke.KICK)


def performance(bars: int = 12, style: str = "rock") -> Performance:
    rng = Random(3)
    notes = [
        (step * 120 + int(rng.random() * 40) - 20 if step else 0, note, 20 + int(rng.random() * 100))
        for step in range(bars * STEPS)
        for note in (36, 38, 42, 46)
        if rng.random() < 0.25 or (note == 36 and step % STEPS == 0)
    ]
    return Performance("a", "train", style, 100, quantize(notes, Counter()))


def test_the_styles_of_the_data():
    assert [
        performance(1, style).style_index for style in ("rock", "funk/groove1", "hiphop", "jazz/swing")
    ] == [
        0,
        1,
        2,
        3,
    ]


def test_training_sees_the_input_that_the_product_computes():
    example = performance()
    windows = windows_of([example], hop=4 * STEPS)
    assert len(windows) == 2
    assert windows.mask.sum() == WINDOW + 8 * STEPS
    for row, start in enumerate((0, 4 * STEPS)):
        steps = example.steps[start : start + WINDOW]
        for at in (0, 1, 17, 100):
            expected = np.array(features(steps[:at], 0, 100), np.float32) / ONE
            assert np.array_equal(windows.inputs[row, at], expected)


def test_the_baseline_learns_what_is_usual_on_a_step():
    example = performance()
    model = drum_model(Counts([example] * 20).model(0.3))
    sampling = Sampling(model, 0, 100, Random(1))
    for _ in range(8):
        sampling.bar()
    assert all(sampling.history[bar * STEPS][KICK] for bar in range(8))
    assert per_step(likelihood(model, [example]))["total"] > 0


def test_integers_compute_what_the_network_computes():
    torch = pytest.importorskip("torch")
    from usul_ml.export import model_content
    from usul_ml.network import DrumNetwork

    torch.manual_seed(5)
    network = DrumNetwork(16, 0.0).eval()
    with torch.no_grad():
        for parameter in network.parameters():
            parameter *= 3  # Far from zero, where sigmoid and tanh are not almost straight.
    model = drum_model(model_content("test", network))
    steps = performance(4).steps
    windows = windows_of([performance(4)], hop=WINDOW)
    with torch.no_grad():
        logits, details = network(
            torch.from_numpy(windows.inputs[:1]), torch.from_numpy(windows.combinations[:1])
        )

    state = model.start()
    for at in range(len(steps)):
        state, prediction = model.step(state, steps[:at], 0, 100)
        assert np.abs(np.array(prediction.combinations) / ONE - logits[0, at].numpy()).max() < 0.05
        combination = int(windows.combinations[0, at])
        for voice, (velocities, offsets) in enumerate(prediction.details(combination)):
            expected = details[0, at, voice].numpy()
            assert np.abs(np.array(velocities + offsets) / ONE - expected).max() < 0.05


def test_a_bar_with_hardly_any_hits_is_no_copy():
    def bar(*steps):
        return [((100, 0), None, None, None) if step in steps else SILENCE for step in range(STEPS)]

    performance = SimpleNamespace(bars=[bar(0), bar(0, 4, 8, 12)])
    result = TrainingBars([performance]).compare([bar(0) + bar(0, 4, 8, 12)])
    assert (result["bars"], result["copies"], result["copies_of_sparser_bars"]) == (1, 1, 1)
