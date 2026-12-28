"""The point where the loop starts again: measured for every kit, both rhythms, and every mix preset."""

from dataclasses import replace

import numpy as np
import pytest

from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.model import BeatParameters, Tempo, TempoUnit
from usul_worker.catalog import catalog, service_kit
from usul_worker.sampler import PEAK, Sampler, sample_position
from usul_worker.usul_template import load_usul

ROMAN, MAQSUM = "roman-9-8-2223", "darbuka-4-4-maqsum"
SEEDS = (7, 21, 4_000_000_000)
CASES = [
    (kit.id, usul, preset)
    for kit in catalog().kits.values()
    for usul in (ROMAN, MAQSUM)
    for preset in (None, *(catalog().presets if kit.presets and usul == MAQSUM else ()))
]


def beat_of(usul_id: str, preset: str | None, seed: int):
    parameters = BeatParameters(usul_id, Tempo(110, TempoUnit.QUARTER), seed, 0.7, 0.4, 0.5)
    beat = generate_beat(load_usul(usul_id), parameters, GROOVE_MODELS["rule-based"])
    return replace(beat, preset=catalog().presets[preset]) if preset else beat


def played_on(sampler: Sampler, beat, turn_kept: int = 1) -> np.ndarray:
    """One of three rounds of the same hits on a long tape, where nothing starts again."""
    rounds = 3
    frames = sample_position(beat.pattern, beat.pattern.total_ticks)
    hits = list(sampler.hits(beat))
    longest = max(len(sound) for _, sound, _, _ in hits)
    assert longest < frames, "a sound longer than the loop needs more rounds"
    tape = np.zeros((frames * rounds + longest, 2))
    for turn in range(rounds):
        for _, sound, gain, start in hits:
            begin = turn * frames + start
            cut = max(0, -begin)
            tape[begin + cut : begin + len(sound)] += sound[cut:] * gain
    return tape[turn_kept * frames : (turn_kept + 1) * frames]


def step_at_the_loop_point(audio: np.ndarray) -> float:
    """The step from the last frame to the first, compared with the largest one inside the beat."""
    steps = np.abs(np.diff(np.concatenate([audio, audio[:1]]), axis=0)).max(axis=1)
    return float(steps[-1] / steps[:-1].max())


@pytest.mark.parametrize(("kit_id", "usul_id", "preset"), CASES)
def test_the_loop_goes_on_without_a_click(kit_id, usul_id, preset):
    sampler = Sampler(service_kit(kit_id))
    for seed in SEEDS:
        beat = beat_of(usul_id, preset, seed)
        audio = sampler.render(beat)
        # Not a sample is different from a drummer who never stops.
        endless = played_on(sampler, beat)
        np.testing.assert_allclose(audio, endless * (PEAK / np.abs(endless).max()), atol=1e-9)
        # The first stroke begins at the loop point, so a small step of its attack is there.
        assert step_at_the_loop_point(audio) < 0.5


@pytest.mark.parametrize(("kit_id", "usul_id", "preset"), CASES)
def test_no_sound_begins_or_ends_with_a_cut(kit_id, usul_id, preset):
    """A cut in a take would click at every hit, also at the loop point."""
    sampler = Sampler(service_kit(kit_id))
    sounds = {id(sound): (stroke, sound) for stroke, sound, _, _ in sampler.hits(beat_of(usul_id, preset, 7))}
    for stroke, sound in sounds.values():
        inside = np.abs(np.diff(sound, axis=0)).max()
        assert np.abs(sound[-1]).max() < 0.02 * inside, f"end of {stroke}"
        assert np.abs(sound[0]).max() < 0.5 * inside, f"start of {stroke}"


def test_the_measurement_finds_a_loop_that_forgets_its_tails():
    """The first round of the tape has no sounds of an earlier one at its beginning."""
    sampler = Sampler(service_kit("darbuka-deep"))
    beat = beat_of(MAQSUM, None, 7)
    audio = sampler.render(beat)
    cut = played_on(sampler, beat, turn_kept=0)
    assert np.abs(cut * (PEAK / np.abs(cut).max()) - audio).max() > 0.01
    clicking = audio.copy()
    clicking[-1] = PEAK
    assert step_at_the_loop_point(clicking) > 0.9
