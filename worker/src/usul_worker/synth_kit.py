"""Builds the first kit from sine waves and noise. No recordings and no external samples are used.

The result is a normal kit directory, read by the same loader as a recorded kit. Raise KIT_VERSION when a
sound changes, otherwise an existing kit directory is not rebuilt.
"""

from collections.abc import Callable
from pathlib import Path

import numpy as np
import yaml

from usul_worker.beat.model import Stroke
from usul_worker.config import REPO_ROOT
from usul_worker.kit import KIT_FILE
from usul_worker.wav import SAMPLE_RATE, encode_wav

KIT_NAME = "synth-basic"
KIT_VERSION = "1"
KIT_DIR = REPO_ROOT / "worker" / "kits" / KIT_NAME
NOISE_SEED = 1

DARBUKA_LAYERS = (60, 90, 127)
TRAP_LAYERS = (80, 127)

# (stroke, layers, takes per layer, gain in dB, pan)
SOUNDS = (
    (Stroke.DUM, DARBUKA_LAYERS, 4, 0.0, 0.0),
    (Stroke.TEK, DARBUKA_LAYERS, 4, -3.0, 0.12),
    (Stroke.KA, DARBUKA_LAYERS, 4, -4.0, -0.12),
    (Stroke.KICK, TRAP_LAYERS, 1, -1.0, 0.0),
    (Stroke.SNARE, TRAP_LAYERS, 2, -6.0, 0.0),
    (Stroke.CLAP, TRAP_LAYERS, 2, -6.0, 0.1),
    (Stroke.CLOSED_HAT, TRAP_LAYERS, 3, -9.0, -0.3),
    (Stroke.OPEN_HAT, TRAP_LAYERS, 2, -11.0, -0.3),
)

# Frequency in Hz, level and decay time in seconds of the ringing parts of a rim stroke.
RIM_MODES = (
    (620, 0.5, 0.090),
    (1180, 0.9, 0.070),
    (1790, 0.8, 0.055),
    (2460, 0.6, 0.040),
    (3350, 0.45, 0.030),
    (4700, 0.3, 0.020),
)


def ensure_synth_kit(directory: Path = KIT_DIR) -> Path:
    """Build the kit unless this version is already there."""
    path = directory / KIT_FILE
    if not path.is_file() or path.read_text(encoding="utf-8") != _description():
        build_synth_kit(directory)
    return directory


def build_synth_kit(directory: Path) -> None:
    (directory / "sounds").mkdir(parents=True, exist_ok=True)
    # kit.yaml is written last, so a kit that was only partly written is never used.
    (directory / KIT_FILE).unlink(missing_ok=True)
    rng = np.random.Generator(np.random.PCG64(NOISE_SEED))
    for stroke, layers, takes, _, _ in SOUNDS:
        for layer in range(len(layers)):
            hardness = (layer + 1) / len(layers)
            for take in range(takes):
                samples = _finish(_SYNTHS[stroke](hardness, rng))
                (directory / _file_name(stroke, layer, take)).write_bytes(encode_wav(samples))
    (directory / KIT_FILE).write_text(_description(), encoding="utf-8", newline="\n")


def _description() -> str:
    sounds = {
        stroke.value: {
            "gain_db": gain,
            "pan": pan,
            "layers": [
                {
                    "max_velocity": limit,
                    "files": [_file_name(stroke, layer, take) for take in range(takes)],
                }
                for layer, limit in enumerate(layers)
            ],
        }
        for stroke, layers, takes, gain, pan in SOUNDS
    }
    kit = {
        "format_version": 1,
        "name": KIT_NAME,
        "version": KIT_VERSION,
        "source": "Synthesized by worker/src/usul_worker/synth_kit.py. No external samples.",
        "sounds": sounds,
    }
    return yaml.safe_dump(kit, sort_keys=False)


def _file_name(stroke: Stroke, layer: int, take: int) -> str:
    return f"sounds/{stroke}-{layer + 1}-{take + 1}.wav"


def _dum(hardness: float, rng: np.random.Generator) -> np.ndarray:
    time = _time(0.7)
    tuning = _near_one(rng, 0.008)
    phase = _phase(95 * tuning * (1 + 0.3 * hardness * np.exp(-time / 0.02)))
    body = np.sin(phase) * np.exp(-time / 0.15)
    body += 0.35 * _near_one(rng, 0.15) * np.sin(1.59 * phase) * np.exp(-time / 0.07)
    body += 0.2 * _near_one(rng, 0.15) * np.sin(2.14 * phase) * np.exp(-time / 0.045)
    return body + (0.1 + 0.3 * hardness) * _noise(rng, len(time), 80, 1200) * np.exp(-time / 0.012)


def _rim(hardness: float, rng: np.random.Generator, pitch: float, decay: float) -> np.ndarray:
    time = _time(0.45)
    tuning = pitch * _near_one(rng, 0.008)
    sound = 0.6 * hardness * _noise(rng, len(time), 2500, 9000) * np.exp(-time / 0.006)
    for index, (frequency, level, ring) in enumerate(RIM_MODES):
        # A softer stroke has less of the high parts.
        level *= _near_one(rng, 0.12) * (0.35 + 0.65 * hardness) ** (index / 2)
        sound += level * np.sin(2 * np.pi * frequency * tuning * time) * np.exp(-time / (ring * decay))
    return sound


def _tek(hardness: float, rng: np.random.Generator) -> np.ndarray:
    return _rim(hardness, rng, pitch=1.0, decay=1.0)


def _ka(hardness: float, rng: np.random.Generator) -> np.ndarray:
    return _rim(hardness * 0.8, rng, pitch=0.93, decay=0.75)


def _kick(hardness: float, rng: np.random.Generator) -> np.ndarray:
    time = _time(1.0)
    phase = _phase(48 + 110 * np.exp(-time / 0.03))
    body = np.tanh((1 + hardness) * np.sin(phase)) * np.exp(-time / 0.25)
    return body + 0.15 * hardness * _noise(rng, len(time), 800, 5000) * np.exp(-time / 0.004)


def _snare(hardness: float, rng: np.random.Generator) -> np.ndarray:
    time = _time(0.4)
    tone = np.sin(2 * np.pi * 185 * time) + 0.6 * np.sin(2 * np.pi * 330 * time)
    noise = _noise(rng, len(time), 1200, 9000)
    return 0.5 * tone * np.exp(-time / 0.05) + (0.6 + 0.5 * hardness) * noise * np.exp(-time / 0.08)


def _clap(hardness: float, rng: np.random.Generator) -> np.ndarray:
    time = _time(0.4)
    noise = _noise(rng, len(time), 900, 3500 + 1500 * hardness)
    envelope = 0.7 * np.exp(-time / 0.07)
    for start in (0.0, 0.011, 0.022):
        envelope += np.where(time >= start, np.exp(-(time - start) / 0.004), 0)
    return noise * envelope


def _hat(rng: np.random.Generator, seconds: float, decay: float) -> np.ndarray:
    time = _time(seconds)
    metal = sum(np.sign(np.sin(2 * np.pi * f * time)) for f in (3170, 4210, 5430, 6790, 8210))
    noise = _noise(rng, len(time), 7000, 14000)
    return (noise + 0.08 * metal) * np.exp(-time / decay)


def _closed_hat(hardness: float, rng: np.random.Generator) -> np.ndarray:
    return _hat(rng, 0.15, 0.015 + 0.012 * hardness)


def _open_hat(hardness: float, rng: np.random.Generator) -> np.ndarray:
    return _hat(rng, 0.5, 0.08 + 0.04 * hardness)


_SYNTHS: dict[Stroke, Callable[[float, np.random.Generator], np.ndarray]] = {
    Stroke.DUM: _dum,
    Stroke.TEK: _tek,
    Stroke.KA: _ka,
    Stroke.KICK: _kick,
    Stroke.SNARE: _snare,
    Stroke.CLAP: _clap,
    Stroke.CLOSED_HAT: _closed_hat,
    Stroke.OPEN_HAT: _open_hat,
}


def _time(seconds: float) -> np.ndarray:
    return np.arange(round(seconds * SAMPLE_RATE)) / SAMPLE_RATE


def _phase(frequency: np.ndarray) -> np.ndarray:
    return 2 * np.pi * np.cumsum(frequency) / SAMPLE_RATE


def _near_one(rng: np.random.Generator, width: float) -> float:
    return 1 + (2 * rng.random() - 1) * width


def _noise(rng: np.random.Generator, length: int, low: float, high: float) -> np.ndarray:
    """White noise between two frequencies, with soft edges and a peak of 1."""
    spectrum = np.fft.rfft(2 * rng.random(length) - 1)
    frequency = np.maximum(np.fft.rfftfreq(length, 1 / SAMPLE_RATE), 1)
    spectrum /= np.sqrt((1 + (low / frequency) ** 6) * (1 + (frequency / high) ** 6))
    noise = np.fft.irfft(spectrum, length)
    return noise / np.abs(noise).max()


def _finish(sound: np.ndarray) -> np.ndarray:
    """Mono file with a peak of 0.9 that starts and ends at zero."""
    ramp_in, ramp_out = round(0.0005 * SAMPLE_RATE), round(0.02 * SAMPLE_RATE)
    sound = sound.copy()
    sound[:ramp_in] *= np.linspace(0, 1, ramp_in)
    sound[-ramp_out:] *= np.linspace(1, 0, ramp_out)
    return (0.9 * sound / np.abs(sound).max()).reshape(-1, 1)
