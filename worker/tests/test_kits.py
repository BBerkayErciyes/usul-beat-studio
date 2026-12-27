"""The three synthesized kits and their comparison."""

import numpy as np
import pytest

from usul_worker.cli import main
from usul_worker.kit import load_kit
from usul_worker.loudness import loudness, weighted
from usul_worker.synth_kit import CLAY_KIT, DEFAULT_KIT, METAL_KIT, build_synth_kit
from usul_worker.wav import SAMPLE_RATE, decode_wav


@pytest.fixture(scope="module")
def kits(tmp_path_factory):
    result = {}
    for kit in (DEFAULT_KIT, CLAY_KIT, METAL_KIT):
        directory = tmp_path_factory.mktemp(kit.name)
        build_synth_kit(directory, kit)
        result[kit.name] = load_kit(directory)
    return result


def energy(sound):
    """Level of a stroke in the middle layer in dB, as the ear hears it."""
    take = np.concatenate([sound.layers[1].takes[0], np.zeros((SAMPLE_RATE, 2))])
    return 10 * np.log10((weighted(take) ** 2).sum()) + sound.gain_db


def spectrum(sound):
    take = sound.layers[1].takes[0][:, 0]
    return np.fft.rfftfreq(len(take), 1 / SAMPLE_RATE), np.abs(np.fft.rfft(take)) ** 2


def centroid(sound):
    frequency, power = spectrum(sound)
    return (frequency * power).sum() / power.sum()


def test_kits_differ_only_in_the_darbuka(kits):
    basic, *others = kits.values()
    for other in others:
        assert other.sha256 != basic.sha256
        for stroke, sound in basic.sounds.items():
            same = all(
                np.array_equal(a, b)
                for mine, its in zip(sound.layers, other.sounds[stroke].layers, strict=True)
                for a, b in zip(mine.takes, its.takes, strict=True)
            )
            assert same == (stroke not in ("dum", "tek", "ka")), stroke


def test_kits_have_the_same_balance_but_another_character(kits):
    basic = kits["synth-basic"]
    for kit in kits.values():
        for stroke in ("dum", "tek", "ka"):
            assert energy(kit.sounds[stroke]) == pytest.approx(energy(basic.sounds[stroke]), abs=0.5)

    clay, metal = kits["synth-clay"], kits["synth-metal"]
    for stroke in ("tek", "ka"):
        assert (
            1.3 * centroid(clay.sounds[stroke])
            < centroid(basic.sounds[stroke])
            < (centroid(metal.sounds[stroke]) / 1.3)
        )
    lowest = []
    for kit in (clay, basic, metal):
        frequency, power = spectrum(kit.sounds["dum"])
        lowest.append(frequency[power.argmax()])
    assert lowest == pytest.approx([82, 95, 128], abs=3)


def test_loudness_of_a_sine():
    """BS.1770: a full scale sine of 997 Hz in one channel has -3.01 LUFS."""
    time = np.arange(5 * SAMPLE_RATE) / SAMPLE_RATE
    sine = np.stack([np.sin(2 * np.pi * 997 * time), np.zeros(len(time))], axis=1)
    assert loudness(sine) == pytest.approx(-3.01, abs=0.05)
    assert loudness(sine / 10) == pytest.approx(-23.01, abs=0.05)


def test_comparison_has_six_files_with_the_same_loudness(tmp_path):
    assert main(["kit-comparison", "--out", str(tmp_path)]) == 0
    files = sorted(tmp_path.glob("*.wav"))
    assert [file.stem for file in files] == [
        f"{kit}_{beat}" for kit in ("K1", "K2", "K3") for beat in ("4-4", "9-8")
    ]
    levels = [loudness(decode_wav(file.read_bytes())) for file in files]
    assert levels == pytest.approx([levels[0]] * 6, abs=0.05)
    assert "K3" in (tmp_path / "README.txt").read_text(encoding="utf-8-sig")
