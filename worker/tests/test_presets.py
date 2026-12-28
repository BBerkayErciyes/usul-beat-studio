"""Mix presets: where they apply, what they change, and that a published one never changes."""

from dataclasses import astuple, replace

import numpy as np
import pytest
from beats import DARBUKA, ROMAN, USULS, make_beat

from usul_worker.beat.model import Mix, MixPreset, Stroke, StrokeMix, Track
from usul_worker.catalog import CATALOG, RECORDED, Catalog, CatalogError, catalog, service_kit
from usul_worker.export import encode_beat
from usul_worker.filters import high_shelf, low_pass, shorter_tail
from usul_worker.kit import load_kit
from usul_worker.measure import dum_over_kick, stroke_levels
from usul_worker.sampler import Sampler
from usul_worker.wav import SAMPLE_RATE

PRESETS = tuple(catalog().presets.values())
DEEP = "darbuka-deep"
TRAP = (Stroke.KICK, Stroke.SNARE, Stroke.CLAP, Stroke.CLOSED_HAT, Stroke.OPEN_HAT)


@pytest.fixture(scope="module")
def deep():
    return Sampler(service_kit(DEEP))


def level(sound):
    return 10 * np.log10((sound**2).mean())


def sine(frequency):
    wave = np.sin(2 * np.pi * frequency * np.arange(SAMPLE_RATE) / SAMPLE_RATE)
    return np.stack([wave, wave], axis=1)


@pytest.mark.parametrize("preset", PRESETS, ids=lambda preset: preset.id)
def test_presets_do_not_change_9_8_beats(deep, preset):
    for seed in range(3):
        beat = make_beat(ROMAN, seed=seed)
        assert np.array_equal(deep.render(beat), deep.render(replace(beat, preset=preset)))


def test_new_9_8_beats_and_the_electronic_kit_get_no_preset():
    for kit in catalog().kits:
        assert catalog().preset_for(USULS[ROMAN], kit) is None
    default = catalog().preset(catalog().default_preset)
    chosen = {kit: catalog().preset_for(USULS[DARBUKA], kit) for kit in catalog().kits}
    assert chosen == {"darbuka-dry": default, DEEP: default, "synth-metal": None, "synth-basic": None}


def test_a_preset_does_nothing_when_no_trap_stroke_sounds(deep):
    beat = make_beat(DARBUKA, seed=1)
    alone = replace(beat, mix=Mix(strokes=tuple((stroke, StrokeMix(muted=True)) for stroke in TRAP)))
    assert np.array_equal(deep.render(alone), deep.render(replace(alone, preset=PRESETS[-1])))
    removed = tuple(event for event in beat.pattern.events if event.track is Track.DARBUKA)
    without = replace(beat, pattern=replace(beat.pattern, events=removed))
    assert np.array_equal(deep.render(without), deep.render(replace(without, preset=PRESETS[-1])))


@pytest.mark.parametrize("preset", PRESETS, ids=lambda preset: preset.id)
def test_a_preset_changes_4_4_beats_and_gives_the_same_file_twice(deep, preset):
    beat = make_beat(DARBUKA, seed=1)
    mixed = replace(beat, preset=preset)
    assert not np.array_equal(deep.render(beat), deep.render(mixed))
    assert encode_beat(mixed, deep).wav == encode_beat(mixed, Sampler(service_kit(DEEP))).wav


@pytest.mark.parametrize("kit", ["darbuka-dry", DEEP])
@pytest.mark.parametrize("preset", PRESETS, ids=lambda preset: preset.id)
def test_the_dum_comes_out_from_under_the_kick(kit, preset):
    sampler, beat = Sampler(service_kit(kit)), make_beat(DARBUKA, bpm=95, seed=1)
    mixed = replace(beat, preset=preset)
    before, after = stroke_levels(sampler, beat), stroke_levels(sampler, mixed)
    assert before[Stroke.DUM] < before[Stroke.KICK]
    assert after[Stroke.DUM] > after[Stroke.KICK]
    assert dum_over_kick(sampler, mixed) > dum_over_kick(sampler, beat) + 5
    assert after[Stroke.DUM] - after[Stroke.TEK] > 5


def test_controls_are_added_to_the_preset(deep):
    beat = make_beat(DARBUKA, seed=2)
    tuned = MixPreset("tuned", -2.0)
    by_hand = replace(beat, mix=Mix(darbuka_semitones=-2.0))
    assert np.array_equal(deep.render(replace(beat, preset=tuned)), deep.render(by_hand))
    back = replace(beat, preset=tuned, mix=Mix(darbuka_semitones=2.0))
    assert np.array_equal(deep.render(back), deep.render(beat))


def test_shelf():
    assert level(high_shelf(sine(40), 1100, -8)) == pytest.approx(level(sine(40)), abs=0.05)
    assert level(high_shelf(sine(1100), 1100, -8)) == pytest.approx(level(sine(1100)) - 4, abs=0.05)
    assert level(high_shelf(sine(15000), 1100, -8)) == pytest.approx(level(sine(15000)) - 8, abs=0.1)
    sound = sine(500)
    assert high_shelf(sound, 1100, 0) is sound


def test_low_pass_and_tail():
    assert level(low_pass(sine(1000), 1000)) == pytest.approx(level(sine(1000)) - 3.01, abs=0.05)
    flat = shorter_tail(np.ones((SAMPLE_RATE, 2)), 60, 120)
    assert (flat[: round(0.06 * SAMPLE_RATE)] == 1).all()
    assert flat[round(0.18 * SAMPLE_RATE), 0] == pytest.approx(np.exp(-1), abs=0.001)


def test_published_entries_never_change():
    """Stored beats name them. Add a new id instead of changing one, see docs/adr/0011."""
    kick = (Stroke.KICK, (-1.4, None, (60, 120)))
    hats = [(Stroke.CLOSED_HAT, (-1.9, None, None)), (Stroke.OPEN_HAT, (-1.9, None, None))]
    values = {preset.id: astuple(preset)[1:] for preset in PRESETS}
    assert values == {
        "trap-v1-1": (
            0,
            ((Stroke.TEK, (-2.6, (1100, -8), None)), (Stroke.KA, (-3.1, (1100, -8), None)), kick, *hats),
        ),
        "trap-v2-1": (-3, (kick, *hats)),
        "trap-v3-1": (
            -2,
            ((Stroke.TEK, (-1.9, (1100, -6), None)), (Stroke.KA, (-2.2, (1100, -6), None)), kick, *hats),
        ),
    }
    checksums = {path.name: load_kit(path).sha256[:16] for path in RECORDED.iterdir()}
    assert checksums == {"darbuka-dry": "e485243dd2457e7c", "darbuka-deep": "f67a733683ebc31d"}


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ("default_kit: darbuka-deep", "default_kit: synth-basic"),
        ("default_preset: trap-v3-1", "default_preset: trap-v9-1"),
        ("id: trap-v2-1", "id: trap-v1-1"),
        ("tek: {", "bongo: {"),
        ("darbuka_semitones: -3", "darbuka_semitones: -3.2"),
    ],
)
def test_a_wrong_catalog_is_refused(tmp_path, old, new):
    path = tmp_path / "catalog.yaml"
    path.write_text(CATALOG.read_text(encoding="utf-8").replace(old, new), encoding="utf-8")
    with pytest.raises(CatalogError):
        Catalog(path)
