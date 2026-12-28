"""The learned drum layer around the darbuka, with the model the service offers."""

from functools import cache
from hashlib import sha256
from random import Random

import pytest
from beats import DARBUKA, ROMAN, USULS, make_beat
from hypothesis import given, settings
from hypothesis import strategies as st

from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.learned import STEP_TICKS, STEPS, VELOCITY_LIMITS, VOICES, sample_step
from usul_worker.beat.model import (
    BARS,
    MAX_SEED,
    BeatParameters,
    LearnedDrums,
    ParameterError,
    Stroke,
    Tempo,
    TempoUnit,
    Track,
)
from usul_worker.catalog import catalog, service_drum_model
from usul_worker.midi import write_midi

MODEL = "gmd-gru-v1"
USUL = USULS[DARBUKA]
STYLES = catalog().drum_models[MODEL].styles


@cache
def learned(style="rock", seed=1, density=0.5, variation=0.4, groove=0.5, bpm=95):
    parameters = BeatParameters(DARBUKA, Tempo(bpm, TempoUnit.QUARTER), seed, density, variation, groove)
    drums = (LearnedDrums(style, MODEL), service_drum_model(MODEL))
    return generate_beat(USUL, parameters, GROOVE_MODELS["rule-based"], drums)


def of(beat, track):
    return [event for event in beat.pattern.events if event.track is track]


def step_of(event):
    return event.grid_tick % USUL.bar_ticks // STEP_TICKS


def bar_of(event):
    return event.grid_tick // USUL.bar_ticks


@pytest.mark.parametrize(
    ("style", "expected"),
    [
        ("rock", "e6b557f126cb5c4fa064645ebc2d53b0e3b0755ae3b5be6955990498a51cce09"),
        ("funk", "faa41c5a66515ce4e64788c4eed358adb33f689152e913b2fe3b1219775edbc5"),
        ("hiphop", "0769ea9a91e6d1dcec182c6a091cac1a9166c4c379837d53d6cdd288c4b0c443"),
    ],
)
def test_the_model_id_keeps_its_output(style, expected):
    """If this fails, the model file or the inference code changed. That is a new model id."""
    assert sha256(write_midi(learned(style, seed=42))).hexdigest() == expected


def test_the_offered_styles():
    assert STYLES == ["rock", "funk", "hiphop"]


@pytest.mark.parametrize("style", STYLES)
def test_darbuka_is_that_of_the_trap_beat(style):
    trap = make_beat(DARBUKA, bpm=95, seed=1)
    assert of(learned(style), Track.DARBUKA) == of(trap, Track.DARBUKA)
    assert of(learned(style), Track.TRAP) != of(trap, Track.TRAP)


def test_the_same_request_gives_the_same_beat():
    first = learned("funk", seed=12)
    learned.cache_clear()
    assert learned("funk", seed=12) == first
    assert learned("funk", seed=13) != first
    assert of(learned("hiphop", seed=12), Track.TRAP) != of(first, Track.TRAP)


@settings(max_examples=40, deadline=None)
@given(
    style=st.sampled_from(STYLES),
    seed=st.integers(0, MAX_SEED),
    density=st.floats(0, 1),
    variation=st.floats(0, 1),
    groove=st.floats(0, 1),
    bpm=st.integers(60, 170),
)
def test_limits(style, seed, density, variation, groove, bpm):
    beat = learned(style, seed, density, variation, groove, bpm)
    kit = of(beat, Track.TRAP)
    silent_of_darbuka = {(bar_of(event), step_of(event)) for event in of(beat, Track.DARBUKA)}
    assert len({(event.grid_tick, event.stroke) for event in kit}) == len(kit) <= BARS * STEPS * len(VOICES)
    for event in kit:
        assert event.stroke in VOICES
        assert event.grid_tick % STEP_TICKS == 0 and bar_of(event) < BARS
        assert 1 <= event.velocity <= VELOCITY_LIMITS[event.stroke]
        assert -59 <= event.offset < 60
        if step_of(event) == 0 or groove == 0:
            assert event.offset == 0
        # Off their own steps the drums only play where the darbuka is silent.
        every = 4 if event.stroke in (Stroke.KICK, Stroke.SNARE) else 2
        if step_of(event) % every:
            assert (bar_of(event), step_of(event)) not in silent_of_darbuka


@pytest.mark.parametrize("style", STYLES)
def test_fills_stay_with_the_darbuka(style):
    for seed in range(20):
        for event in of(learned(style, seed, density=1), Track.TRAP):
            zone = {3: USUL.short_fill, 7: USUL.big_fill}.get(bar_of(event), range(0))
            if step_of(event) in zone:
                assert event.stroke in (Stroke.KICK, Stroke.SNARE) and step_of(event) % 4 == 0


def test_without_variation_one_bar_is_repeated():
    kit = of(learned(variation=0), Track.TRAP)
    bars = [
        [(step_of(e), e.stroke, e.velocity) for e in kit if bar_of(e) == bar] for bar in (0, 1, 2, 4, 5, 6)
    ]
    assert bars[0] and all(bar == bars[0] for bar in bars)


def test_more_density_gives_more_hits():
    def hits(density):
        return sum(len(of(learned("rock", seed, density=density), Track.TRAP)) for seed in range(10))

    assert hits(0) < hits(0.5) < hits(1)


def test_every_beat_starts_with_drums():
    for style in STYLES:
        for seed in range(30):
            first = [e for e in of(learned(style, seed), Track.TRAP) if bar_of(e) == 0]
            assert any(event.stroke is Stroke.KICK for event in first)


def test_a_rhythm_without_a_kit_is_refused():
    parameters = BeatParameters(ROMAN, Tempo(110, TempoUnit.QUARTER), 1, 0.5, 0.4, 0.5)
    drums = (LearnedDrums("rock", MODEL), service_drum_model(MODEL))
    with pytest.raises(ParameterError):
        generate_beat(USULS[ROMAN], parameters, GROOVE_MODELS["rule-based"], drums)


def test_a_bias_makes_more_voices_likely():
    model = service_drum_model(MODEL)
    _, prediction = model.step(model.start(), [], 0, 95)

    def voices(bias):
        rng = Random(1)
        return sum(
            sum(hit is not None for hit in sample_step(model, prediction, rng, bias)) for _ in range(200)
        )

    assert voices(-8192) < voices(0) < voices(8192)
