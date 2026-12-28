"""Builds the synthesized kits from sine waves and noise. No recordings and no external samples are used.

The result is a normal kit directory, read by the same loader as a recorded kit. Raise the version of a kit
when a sound changes, otherwise an existing kit directory is not rebuilt.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from functools import partial
from pathlib import Path

import numpy as np
import yaml

from usul_worker.beat.model import Stroke
from usul_worker.config import REPO_ROOT
from usul_worker.goblet_drum import DUM, KA, TEK, Drum, Hit, band_noise, strike
from usul_worker.kit import KIT_FILE
from usul_worker.wav import SAMPLE_RATE, encode_wav

KITS_DIR = REPO_ROOT / "worker" / "kits"
NOISE_SEED = 1

Synth = Callable[[float, np.random.Generator], np.ndarray]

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


@dataclass(frozen=True, slots=True)
class SynthKit:
    name: str
    version: str = "1"
    # The strokes that differ from the default kit, and their gain in dB. It keeps the balance of that kit.
    darbuka: dict[Stroke, tuple[Synth, float]] = field(default_factory=dict)

    @property
    def directory(self) -> Path:
        return KITS_DIR / self.name


def ensure_synth_kit(directory: Path | None = None, kit: SynthKit | None = None) -> Path:
    """Build the kit unless this version is already there. Without a kit, the default one."""
    kit = kit or DEFAULT_KIT
    directory = directory or kit.directory
    path = directory / KIT_FILE
    if not path.is_file() or path.read_text(encoding="utf-8") != _description(kit):
        build_synth_kit(directory, kit)
    return directory


def build_synth_kit(directory: Path, kit: SynthKit | None = None) -> None:
    kit = kit or DEFAULT_KIT
    (directory / "sounds").mkdir(parents=True, exist_ok=True)
    # kit.yaml is written last, so a kit that was only partly written is never used.
    (directory / KIT_FILE).unlink(missing_ok=True)
    rng = np.random.Generator(np.random.PCG64(NOISE_SEED))
    own_rng = np.random.Generator(np.random.PCG64(NOISE_SEED))
    for stroke, layers, takes, _, _ in SOUNDS:
        for layer in range(len(layers)):
            hardness = (layer + 1) / len(layers)
            for take in range(takes):
                # Also made when it is replaced, so that the trap drums of all kits are the same.
                sound = _SYNTHS[stroke](hardness, rng)
                if stroke in kit.darbuka:
                    sound = kit.darbuka[stroke][0](hardness, own_rng)
                (directory / _file_name(stroke, layer, take)).write_bytes(encode_wav(_finish(sound)))
    (directory / KIT_FILE).write_text(_description(kit), encoding="utf-8", newline="\n")


def _description(kit: SynthKit) -> str:
    sounds = {
        stroke.value: {
            "gain_db": kit.darbuka[stroke][1] if stroke in kit.darbuka else gain,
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
    description = {
        "format_version": 1,
        "name": kit.name,
        "version": kit.version,
        "source": "Synthesized by worker/src/usul_worker/synth_kit.py. No external samples.",
        "sounds": sounds,
    }
    return yaml.safe_dump(description, sort_keys=False)


def _file_name(stroke: Stroke, layer: int, take: int) -> str:
    return f"sounds/{stroke}-{layer + 1}-{take + 1}.wav"


def _dum(hardness: float, rng: np.random.Generator) -> np.ndarray:
    time = _time(0.7)
    tuning = _near_one(rng, 0.008)
    phase = _phase(95 * tuning * (1 + 0.3 * hardness * np.exp(-time / 0.02)))
    body = np.sin(phase) * np.exp(-time / 0.15)
    body += 0.35 * _near_one(rng, 0.15) * np.sin(1.59 * phase) * np.exp(-time / 0.07)
    body += 0.2 * _near_one(rng, 0.15) * np.sin(2.14 * phase) * np.exp(-time / 0.045)
    return body + (0.1 + 0.3 * hardness) * band_noise(rng, len(time), 80, 1200) * np.exp(-time / 0.012)


def _rim(hardness: float, rng: np.random.Generator, pitch: float, decay: float) -> np.ndarray:
    time = _time(0.45)
    tuning = pitch * _near_one(rng, 0.008)
    sound = 0.6 * hardness * band_noise(rng, len(time), 2500, 9000) * np.exp(-time / 0.006)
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
    return body + 0.15 * hardness * band_noise(rng, len(time), 800, 5000) * np.exp(-time / 0.004)


def _snare(hardness: float, rng: np.random.Generator) -> np.ndarray:
    time = _time(0.4)
    tone = np.sin(2 * np.pi * 185 * time) + 0.6 * np.sin(2 * np.pi * 330 * time)
    noise = band_noise(rng, len(time), 1200, 9000)
    return 0.5 * tone * np.exp(-time / 0.05) + (0.6 + 0.5 * hardness) * noise * np.exp(-time / 0.08)


def _clap(hardness: float, rng: np.random.Generator) -> np.ndarray:
    time = _time(0.4)
    noise = band_noise(rng, len(time), 900, 3500 + 1500 * hardness)
    envelope = 0.7 * np.exp(-time / 0.07)
    for start in (0.0, 0.011, 0.022):
        envelope += np.where(time >= start, np.exp(-(time - start) / 0.004), 0)
    return noise * envelope


def _hat(rng: np.random.Generator, seconds: float, decay: float) -> np.ndarray:
    time = _time(seconds)
    metal = sum(np.sign(np.sin(2 * np.pi * f * time)) for f in (3170, 4210, 5430, 6790, 8210))
    noise = band_noise(rng, len(time), 7000, 14000)
    return (noise + 0.08 * metal) * np.exp(-time / decay)


def _closed_hat(hardness: float, rng: np.random.Generator) -> np.ndarray:
    return _hat(rng, 0.15, 0.015 + 0.012 * hardness)


def _open_hat(hardness: float, rng: np.random.Generator) -> np.ndarray:
    return _hat(rng, 0.5, 0.08 + 0.04 * hardness)


_SYNTHS: dict[Stroke, Synth] = {
    Stroke.DUM: _dum,
    Stroke.TEK: _tek,
    Stroke.KA: _ka,
    Stroke.KICK: _kick,
    Stroke.SNARE: _snare,
    Stroke.CLAP: _clap,
    Stroke.CLOSED_HAT: _closed_hat,
    Stroke.OPEN_HAT: _open_hat,
}


# A thick skin on clay: loose head, low air resonance, much damping.
CLAY = Drum(
    air=82,
    air_decay=0.11,
    head=265,
    head_decay=0.060,
    high_damping=0.35,
    glide=0.05,
    contact=0.00075,
    noise=(900, 3800),
    noise_level=0.45,
    noise_decay=0.007,
)
# A thin tight head on metal: high modes, little damping, and a body that rings a little.
METAL = Drum(
    air=128,
    air_decay=0.23,
    head=455,
    head_decay=0.120,
    high_damping=0.16,
    glide=0.14,
    contact=0.00005,
    noise=(3500, 13000),
    noise_level=0.7,
    noise_decay=0.0025,
    shell=((3150, 0.30, 0.13), (5230, 0.25, 0.10), (7480, 0.18, 0.07)),
)


def _goblet(drum: Drum, gains: tuple[float, float, float]) -> dict[Stroke, tuple[Synth, float]]:
    hits = ((Stroke.DUM, DUM, 0.9), (Stroke.TEK, TEK, 0.6), (Stroke.KA, KA, 0.5))
    return {
        stroke: (partial(_strike, drum, hit, seconds), gain)
        for (stroke, hit, seconds), gain in zip(hits, gains, strict=True)
    }


def _strike(drum: Drum, hit: Hit, seconds: float, hardness: float, rng: np.random.Generator) -> np.ndarray:
    return strike(drum, hit, hardness, rng, seconds)


DEFAULT_KIT = SynthKit("synth-basic")
CLAY_KIT = SynthKit("synth-clay", darbuka=_goblet(CLAY, (-0.5, 3.8, 3.1)))
METAL_KIT = SynthKit("synth-metal", darbuka=_goblet(METAL, (-0.2, -1.8, -2.0)))


def _time(seconds: float) -> np.ndarray:
    return np.arange(round(seconds * SAMPLE_RATE)) / SAMPLE_RATE


def _phase(frequency: np.ndarray) -> np.ndarray:
    return 2 * np.pi * np.cumsum(frequency) / SAMPLE_RATE


def _near_one(rng: np.random.Generator, width: float) -> float:
    return 1 + (2 * rng.random() - 1) * width


def _finish(sound: np.ndarray) -> np.ndarray:
    """Mono file with a peak of 0.9 that starts and ends at zero."""
    ramp_in, ramp_out = round(0.0005 * SAMPLE_RATE), round(0.02 * SAMPLE_RATE)
    sound = sound.copy()
    sound[:ramp_in] *= np.linspace(0, 1, ramp_in)
    sound[-ramp_out:] *= np.linspace(1, 0, ramp_out)
    return (0.9 * sound / np.abs(sound).max()).reshape(-1, 1)
