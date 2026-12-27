"""WAV files, kits and the sampler."""

from dataclasses import replace

import numpy as np
import pytest
import yaml
from beats import DARBUKA, ROMAN, beats, make_beat
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from usul_worker.beat.model import Role, Track
from usul_worker.kit import KitError, load_kit
from usul_worker.sampler import Sampler, _add_circular, sample_position
from usul_worker.synth_kit import build_synth_kit, ensure_synth_kit
from usul_worker.wav import WavError, decode_wav, encode_wav

LSB = 1 / (2**23 - 1)


def rise(audio, position, window=132):
    """Energy in the 3 ms after a frame compared with the 3 ms before it, in high frequencies."""
    mono = audio.mean(axis=1)
    edges = np.diff(np.concatenate([mono[-1:], mono])) ** 2
    frames = np.arange(position - window, position + window) % len(mono)
    before, after = edges[frames[:window]].sum(), edges[frames[window:]].sum()
    return after / (before + 1e-9)


# WAV


@given(st.lists(st.tuples(st.floats(-1, 1), st.floats(-1, 1)), min_size=1, max_size=50))
def test_wav_round_trip(frames):
    samples = np.array(frames)
    assert np.abs(decode_wav(encode_wav(samples)) - samples).max() <= LSB


@pytest.mark.parametrize("value", [1.01, -1.01, np.nan, np.inf])
def test_bad_audio_is_refused(value):
    with pytest.raises(WavError):
        encode_wav(np.array([[0.0, value]]))


def test_something_else_than_wav_is_refused():
    with pytest.raises(WavError, match="not a PCM WAV file"):
        decode_wav(b"no audio")


# Sampler


@settings(deadline=None, max_examples=12, suppress_health_check=[HealthCheck.too_slow])
@given(beat=beats())
def test_rendered_audio(kit, beat):
    audio = decode_wav(encode_wav(Sampler(kit).render(beat)))
    usul = beat.pattern.usul
    quarters = 8 * usul.meter[0] * 4 / usul.meter[1]
    # MIDI rounds the tempo to a microsecond per quarter note, which is far less than one frame per beat.
    assert abs(len(audio) - quarters * 60 / float(beat.pattern.tempo.quarter_bpm) * 44100) <= 2
    assert audio.shape[1] == 2
    assert np.isfinite(audio).all()
    assert np.abs(audio).max() == pytest.approx(10 ** (-1 / 20), abs=1e-6)
    assert np.sqrt((audio**2).mean()) > 0.02


@pytest.mark.parametrize(
    ("usul_id", "bpm", "unit", "frames"),
    [
        (ROMAN, 120, "quarter", 18 * 44100),
        (ROMAN, 120, "eighth", 36 * 44100),
        (DARBUKA, 120, "quarter", 16 * 44100),
        (ROMAN, 95, "quarter", 1002695),  # 36 quarter notes x 631579 microseconds
    ],
)
def test_exact_frame_count(kit, usul_id, bpm, unit, frames):
    assert len(Sampler(kit).render(make_beat(usul_id, bpm=bpm, unit=unit))) == frames


@pytest.mark.parametrize("usul_id", [ROMAN, DARBUKA])
@pytest.mark.parametrize("model", ["straight", "rule-based"])
def test_anchors_sound_where_they_should(kit, usul_id, model):
    beat = make_beat(usul_id, seed=3, model=model)
    if model == "rule-based":
        # Trap hits stay on the grid, so they can start a few milliseconds before a moved darbuka stroke.
        # The check needs silence before the stroke, so it looks at the darbuka alone.
        darbuka = tuple(event for event in beat.pattern.events if event.track is Track.DARBUKA)
        beat = replace(beat, pattern=replace(beat.pattern, events=darbuka))
    audio = Sampler(kit).render(beat)
    anchors = [e for e in beat.pattern.events if e.role is Role.ANCHOR and e.track is Track.DARBUKA]
    assert len(anchors) == 8 * len(beat.pattern.usul.anchors)
    for event in anchors:
        assert rise(audio, sample_position(beat.pattern, event.tick)) > 2, event


def test_onset_check_fails_away_from_a_stroke(kit):
    """Guards the test above: without a stroke there is no rise."""
    beat = make_beat(ROMAN, density=0, model="straight")
    audio = Sampler(kit).render(beat)
    silent_step = sample_position(beat.pattern, 16 * 120)
    assert rise(audio, silent_step) < 2


def test_same_input_gives_identical_audio(kit):
    first, second = (Sampler(kit).render(make_beat(DARBUKA, seed=5)) for _ in range(2))
    assert encode_wav(first) == encode_wav(second)
    assert encode_wav(first) != encode_wav(Sampler(kit).render(make_beat(DARBUKA, seed=6)))


def test_tail_continues_at_the_start():
    mix = np.zeros((5, 2))
    _add_circular(mix, np.arange(1, 9).repeat(2).reshape(-1, 2).astype(float), 3)
    assert mix[:, 0].tolist() == [3 + 8, 4, 5, 1 + 6, 2 + 7]


@pytest.mark.parametrize("usul_id", [ROMAN, DARBUKA])
def test_loop_has_no_click(kit, usul_id):
    """The step from the last to the first frame is not larger than normal steps in the audio."""
    audio = Sampler(kit).render(make_beat(usul_id, density=1))
    steps = np.abs(np.diff(audio, axis=0)).max(axis=1)
    assert np.abs(audio[0] - audio[-1]).max() <= np.quantile(steps, 0.99)
    assert np.abs(audio[-1]).max() > 0, "a tail should still sound at the end"


# Kits


def test_synth_kit_is_deterministic(kit, tmp_path):
    build_synth_kit(tmp_path)
    assert load_kit(tmp_path).sha256 == kit.sha256


def test_synth_kit_is_rebuilt_only_when_needed(tmp_path):
    ensure_synth_kit(tmp_path)
    sound = tmp_path / "sounds" / "dum-1-1.wav"
    sound.write_bytes(b"changed")
    ensure_synth_kit(tmp_path)
    assert sound.read_bytes() == b"changed"
    (tmp_path / "kit.yaml").write_text("version: old\n", encoding="utf-8")
    ensure_synth_kit(tmp_path)
    assert load_kit(tmp_path).version == "1"


def test_synth_kit_has_layers_and_different_takes(kit):
    for stroke in ("dum", "tek", "ka"):
        layers = kit.sounds[stroke].layers
        assert len(layers) == 3
        for layer in layers:
            assert len({take.tobytes() for take in layer.takes}) == len(layer.takes) == 4


def write_kit(directory, sounds):
    description = {
        "format_version": 1,
        "name": "recorded",
        "version": "1",
        "source": "test",
        "sounds": sounds,
    }
    (directory / "kit.yaml").write_text(yaml.safe_dump(description), encoding="utf-8")


def one_file(name="hit.wav", limit=127):
    return {"layers": [{"max_velocity": limit, "files": [name]}]}


def test_another_kit_works_without_code_changes(tmp_path):
    """One quiet stereo file for every stroke. The loader brings it to full level."""
    hit = np.linspace(0.05, 0, 2000).repeat(2).reshape(-1, 2)
    (tmp_path / "hit.wav").write_bytes(encode_wav(hit))
    write_kit(tmp_path, {stroke: one_file() for stroke in ("dum", "tek", "ka")})
    other = load_kit(tmp_path)
    assert other.sounds["dum"].layers[0].takes[0].max() == pytest.approx(1)
    assert np.abs(Sampler(other).render(make_beat(ROMAN))).max() > 0.8
    with pytest.raises(KitError, match=r"kit recorded has no sound for: .*kick"):
        Sampler(other).render(make_beat(DARBUKA))


@pytest.mark.parametrize(
    ("sounds", "expected"),
    [
        ({"dum": one_file("missing.wav")}, "missing.wav is not in"),
        ({"dum": one_file("../outside.wav")}, "is not in"),
        ({"dum": one_file("silent.wav")}, "is silent"),
        ({"dum": one_file("text.wav")}, "not a PCM WAV file"),
        ({"dum": one_file(limit=100)}, "end at 127"),
        ({"boom": one_file()}, "boom"),
        ({}, "sounds"),
    ],
)
def test_broken_kit_is_reported(tmp_path, sounds, expected):
    directory = tmp_path / "kit"
    directory.mkdir()
    (tmp_path / "outside.wav").write_bytes(encode_wav(np.ones((10, 1))))
    (directory / "silent.wav").write_bytes(encode_wav(np.zeros((10, 1))))
    (directory / "text.wav").write_bytes(b"text")
    write_kit(directory, sounds)
    with pytest.raises(KitError, match=expected):
        load_kit(directory)


def test_missing_kit_is_reported(tmp_path):
    with pytest.raises(KitError, match=r"no kit\.yaml"):
        load_kit(tmp_path)
