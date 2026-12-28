"""Modal synthesis of a goblet drum: the air in the body, the modes of the head and the touch of the hand.

Mode frequencies come from a published measurement of a doumbek. What is excited follows from the place of the
stroke. Sources and assumptions: docs/design/phase-4b-kits.md. It is a model, not a copy of a real instrument.
"""

from dataclasses import dataclass

import numpy as np

from usul_worker.wav import SAMPLE_RATE

_LOWEST = 2.405  # first zero of the Bessel function J_0

# (nodal diameters m, zero of J_m, frequency relative to the lowest mode of the head)
# Measured by Sorensen on a doumbek: 313, 440, 565, 787, 845 and 962 Hz.
_MEASURED = (
    (0, _LOWEST, 1.00),
    (1, 3.832, 1.41),
    (0, 5.520, 1.81),
    (1, 7.016, 2.51),
    (3, 6.380, 2.70),
    (2, 8.417, 3.07),
)
# Not measured there. An ideal membrane has the ratio of the zeros. The measured ratios are about 12 percent
# below the ideal ones, so these are lowered in the same way.
_IDEAL = (
    (0, 8.654), (5, 8.771), (3, 9.761), (6, 9.936), (1, 10.173), (4, 11.065), (7, 11.086), (2, 11.620),
    (0, 11.792), (8, 12.225), (5, 12.339), (3, 13.015), (1, 13.324), (9, 13.354), (6, 13.589), (4, 14.373),
    (2, 14.796), (0, 14.931),
)  # fmt: skip
HEAD_MODES = _MEASURED + tuple((order, zero, 0.88 * zero / _LOWEST) for order, zero in _IDEAL)


@dataclass(frozen=True, slots=True)
class Drum:
    """Frequencies in Hz, times in seconds."""

    air: float  # resonance of the air in the body, the low part of a dum
    air_decay: float
    head: float  # lowest mode of the head
    head_decay: float
    high_damping: float  # how much faster the higher modes die away
    glide: float  # part by which a hard stroke starts higher, because it stretches the head
    contact: float  # time that a finger stays on the head. Longer is duller
    noise: tuple[float, float]  # band of the touch
    noise_level: float
    noise_decay: float
    shell: tuple[tuple[float, float, float], ...] = ()  # frequency, level, decay of a ringing body


@dataclass(frozen=True, slots=True)
class Hit:
    radius: float  # 0 is the middle of the head, 1 the rim
    air: float  # level of the air resonance
    low: float  # factor on the two lowest modes, which a finger that rests on the head holds back
    contact: float  # factor on the contact time
    decay: float  # factor on the ringing. A resting hand makes it shorter
    noise: float


DUM = Hit(radius=0.30, air=1.0, low=1.0, contact=4.0, decay=1.0, noise=0.4)
TEK = Hit(radius=0.93, air=0.03, low=0.35, contact=1.0, decay=1.0, noise=1.0)
KA = Hit(radius=0.90, air=0.02, low=0.35, contact=1.4, decay=0.7, noise=0.8)


def strike(drum: Drum, hit: Hit, hardness: float, rng: np.random.Generator, seconds: float) -> np.ndarray:
    """One stroke. `hardness` is 0 to 1. Every call draws small differences, as between two real strokes."""
    time = np.arange(round(seconds * SAMPLE_RATE)) / SAMPLE_RATE
    tuning = _near_one(rng, 0.006)
    radius = hit.radius + 0.03 * (2 * rng.random() - 1)
    contact = drum.contact * hit.contact * (1.5 - 0.5 * hardness)
    bend = 1 + drum.glide * hardness * np.exp(-time / 0.025)

    head = np.zeros(len(time))
    levels = [abs(_bessel(order, zero * min(radius, 0.98))) for order, zero, _ in HEAD_MODES]
    levels[:2] = [level * hit.low for level in levels[:2]]
    for (order, _, ratio), level in zip(HEAD_MODES, levels, strict=True):
        frequency = drum.head * ratio * tuning
        level *= _near_one(rng, 0.2) * np.exp(-((frequency * contact) ** 2)) / max(levels)
        decay = drum.head_decay * hit.decay / (1 + drum.high_damping * (ratio - 1))
        # A mode with nodal diameters exists twice, and no head has exactly the same tension everywhere.
        for detune in (0.994, 1.006) if order else (1.0,):
            phase = _phase(frequency * detune * bend)
            head += level / (2 if order else 1) * np.sin(phase) * np.exp(-time / decay)

    air_phase = _phase(drum.air * tuning * (1 + 0.6 * (bend - 1)))
    sound = head * (0.45 if hit.air >= 1 else 1) + hit.air * np.sin(air_phase) * np.exp(
        -time / drum.air_decay
    )
    for frequency, level, decay in drum.shell:
        amount = level * hardness * (0.25 if hit.air >= 1 else 1) * hit.decay
        sound += amount * np.sin(2 * np.pi * frequency * tuning * time) * np.exp(-time / decay)
    touch = band_noise(rng, len(time), *drum.noise) * np.exp(-time / drum.noise_decay)
    return sound + drum.noise_level * hit.noise * (0.3 + 0.7 * hardness) * touch


def band_noise(rng: np.random.Generator, length: int, low: float, high: float) -> np.ndarray:
    """White noise between two frequencies, with soft edges and a peak of 1."""
    spectrum = np.fft.rfft(2 * rng.random(length) - 1)
    frequency = np.maximum(np.fft.rfftfreq(length, 1 / SAMPLE_RATE), 1)
    spectrum /= np.sqrt((1 + (low / frequency) ** 6) * (1 + (frequency / high) ** 6))
    noise = np.fft.irfft(spectrum, length)
    return noise / np.abs(noise).max()


def _bessel(order: int, x: float) -> float:
    """Bessel function of the first kind, from its integral."""
    angle = (np.arange(400) + 0.5) * np.pi / 400
    return float(np.cos(order * angle - x * np.sin(angle)).mean())


def _phase(frequency: np.ndarray) -> np.ndarray:
    return 2 * np.pi * np.cumsum(frequency) / SAMPLE_RATE


def _near_one(rng: np.random.Generator, width: float) -> float:
    return 1 + (2 * rng.random() - 1) * width
