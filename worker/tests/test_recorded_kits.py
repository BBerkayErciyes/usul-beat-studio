"""The two recorded darbukas, the rule for their takes, and what the files must be like."""

import json

import numpy as np
import pytest
import yaml
from beats import DARBUKA, ROMAN, make_beat
from hypothesis import given
from hypothesis import strategies as st

from usul_worker.beat.model import Stroke
from usul_worker.catalog import RECORDED, catalog, service_kit
from usul_worker.config import REPO_ROOT
from usul_worker.kit import KitError, load_kit
from usul_worker.kit_bundle import bundle
from usul_worker.loudness import hit_loudness
from usul_worker.sampler import Sampler, sample_position
from usul_worker.takes import without_repeats
from usul_worker.wav import SAMPLE_RATE

KITS = ("darbuka-dry", "darbuka-deep")
STROKES = (Stroke.DUM, Stroke.TEK, Stroke.KA)
FRAME = SAMPLE_RATE / 1000


@pytest.fixture(params=KITS)
def recorded(request):
    return service_kit(request.param)


def level(sound, take):
    return hit_loudness(np.array(take)) + sound.gain_db


def test_files_in_git_are_few_and_have_their_license():
    files = [path for path in RECORDED.rglob("*") if path.is_file()]
    assert {path.parent.name for path in files} == set(KITS)
    assert sum(path.stat().st_size for path in files) < 2_000_000
    for name in KITS:
        text = (RECORDED / name / "LICENSE.txt").read_text(encoding="utf-8")
        assert "CC0 1.0 Universal" in text
        used = {
            file
            for sound in yaml.safe_load((RECORDED / name / "kit.yaml").read_text(encoding="utf-8"))[
                "sounds"
            ].values()
            for layer in sound["layers"]
            for file in layer["files"]
        }
        assert used == {path.name for path in (RECORDED / name).glob("*.wav")}


def test_every_source_file_is_in_the_manifest():
    manifest = yaml.safe_load((REPO_ROOT / "data" / "manifest.yaml").read_text(encoding="utf-8"))
    entries = [source for source in manifest["sources"] if "darbuka" in str(source.get("files", "")).lower()]
    assert [len(source["files"]) for source in entries] == [12 + 7 + 1, 8 + 1]
    assert all(source["license"] == "CC0-1.0" for source in entries)


def test_all_takes_of_a_stroke_are_used(recorded):
    expected = {"darbuka-dry": (12, 7), "darbuka-deep": (4, 4)}[recorded.name]
    dum, tek = (
        len({number for layer in recorded.sounds[stroke].layers for number in layer.recordings})
        for stroke in (Stroke.DUM, Stroke.TEK)
    )
    assert (dum, tek) == expected


def test_strokes_are_aligned_and_end_in_silence(recorded):
    for stroke in STROKES:
        sound = recorded.sounds[stroke]
        assert sound.onset_frames == pytest.approx(1.5 * FRAME, abs=1)
        for layer in sound.layers:
            for take in layer.takes:
                size = np.abs(take[:, 0])
                onset = np.flatnonzero(size >= 0.1 * size.max())[0]
                # A low pass delays the rise by a few frames.
                assert abs(onset - sound.onset_frames) <= 1.5 * FRAME
                assert size[0] < 0.001 * size.max()
                assert size[-3:].max() < 0.0001 * size.max()


def test_takes_of_a_layer_have_the_same_level_and_tek_is_not_louder_than_dum(recorded):
    mean = {}
    for stroke in STROKES:
        sound = recorded.sounds[stroke]
        levels = [[level(sound, take) for take in layer.takes] for layer in sound.layers]
        assert all(np.ptp(layer) < 1.5 for layer in levels)
        mean[stroke] = [np.mean(layer) for layer in levels]
    for layer in range(2):
        assert mean[Stroke.DUM][layer] > mean[Stroke.TEK][layer] > mean[Stroke.KA][layer]


def test_strokes_are_as_loud_as_in_the_electronic_kit(recorded):
    electronic = service_kit("synth-metal")
    for stroke in STROKES:
        own, other = (
            np.mean([level(kit.sounds[stroke], take) for take in kit.sounds[stroke].layers[-1].takes])
            for kit in (recorded, electronic)
        )
        assert own == pytest.approx(other, abs=1)


def test_trap_drums_are_those_of_the_first_kit(recorded):
    basic = service_kit("synth-basic")
    for stroke in set(basic.sounds) - set(STROKES):
        assert recorded.sounds[stroke] is basic.sounds[stroke]


@pytest.mark.parametrize("usul_id", [ROMAN, DARBUKA])
def test_no_recording_sounds_twice_in_a_row(recorded, usul_id):
    for seed in range(20):
        beat = make_beat(usul_id, seed=seed, density=0.8)
        for stroke in STROKES:
            events = sorted(beat.pattern.events, key=beat.pattern.position)
            velocities = [event.velocity for event in events if event.stroke == stroke]
            chosen = recorded.choose_takes(stroke, velocities)
            layers = recorded.sounds[stroke].layers
            numbers = [layers[layer].recordings[take] for layer, take in chosen]
            assert all(a != b for a, b in zip(numbers, numbers[1:] + numbers[:1], strict=True))


@st.composite
def layered_hits(draw):
    count = draw(st.integers(1, 3))
    shared = draw(st.booleans())
    sizes = draw(st.lists(st.integers(3, 7), min_size=count, max_size=count))
    recordings = [
        [index + (0 if shared else 10 * layer) for index in range(size)] for layer, size in enumerate(sizes)
    ]
    return draw(st.lists(st.integers(0, count - 1), min_size=2, max_size=60)), recordings


def followers(layers, recordings):
    numbers = [recordings[layer][take] for layer, take in without_repeats(layers, recordings)]
    return list(zip(numbers, numbers[1:] + numbers[:1], strict=True))


@given(layered_hits())
def test_three_takes_are_always_enough(case):
    layers, recordings = case
    assert all(a != b for a, b in followers(layers, recordings))
    # A hit keeps its layer when the layer has enough takes.
    assert [layer for layer, _ in without_repeats(layers, recordings)] == layers


@given(st.lists(st.integers(0, 1), min_size=2, max_size=60))
def test_two_takes_borrow_from_the_other_layer(layers):
    two = [[0, 1], [2, 3]]
    assert all(a != b for a, b in followers(layers, two))
    borrowed = sum(layer != own for (layer, _), own in zip(without_repeats(layers, two), layers, strict=True))
    assert borrowed <= (1 if len(set(layers)) == 1 and len(layers) % 2 else 0)


def test_takes_when_there_is_no_choice():
    assert without_repeats([0, 0, 0], [[0, 1], [2, 3]]) == [(0, 0), (0, 1), (1, 0)]
    assert without_repeats([1, 1], [[0], [1]]) == [(1, 0), (1, 0)]
    assert without_repeats([], [[0, 1]]) == []


def test_a_stroke_begins_where_the_event_says(recorded):
    beat = make_beat(ROMAN, seed=3)
    events = sorted(beat.pattern.events, key=beat.pattern.position)
    for event, (stroke, sound, _, start) in zip(events, Sampler(recorded).hits(beat), strict=True):
        size = np.abs(sound).max(axis=1)
        begins = start + np.flatnonzero(size >= 0.1 * size.max())[0]
        assert stroke == event.stroke
        assert abs(begins - sample_position(beat.pattern, beat.pattern.position(event))) <= 1.5 * FRAME


def test_the_loop_has_no_click(recorded):
    audio = Sampler(recorded).render(make_beat(ROMAN, seed=3))
    steps = np.abs(np.diff(np.concatenate([audio, audio[:1]]), axis=0)).max(axis=1)
    # The first stroke starts at the loop point, so the step there is one of an attack, not of a cut.
    assert steps[-1] <= steps[:-1].max() / 2


def test_bundle_has_what_the_browser_needs(recorded):
    description = json.loads(bundle(recorded).description)
    assert description["format_version"] == 2
    dum = description["sounds"]["dum"]
    assert dum["onset_frames"] == recorded.sounds[Stroke.DUM].onset_frames
    assert [take["recording"] for take in dum["layers"][0]["takes"]] == list(
        recorded.sounds[Stroke.DUM].layers[0].recordings
    )


def test_format_1_does_not_accept_the_new_fields(tmp_path):
    text = (RECORDED / "darbuka-deep" / "kit.yaml").read_text(encoding="utf-8")
    (tmp_path / "kit.yaml").write_text(
        text.replace("format_version: 2", "format_version: 1"), encoding="utf-8"
    )
    with pytest.raises(KitError, match="format 1 has no"):
        load_kit(tmp_path)


def test_kits_that_cannot_be_chosen_are_still_known():
    assert catalog().offered == ["darbuka-dry", "darbuka-deep", "synth-metal"]
    assert catalog().default_kit == "darbuka-deep"
    assert service_kit("synth-basic").format_version == 1
