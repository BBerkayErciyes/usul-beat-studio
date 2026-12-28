"""First order filters. web/src/audio/filters.ts has the same arithmetic for the shelf and the tail."""

import math
from itertools import accumulate

import numpy as np

from usul_worker.wav import SAMPLE_RATE


def low_pass(sound: np.ndarray, frequency: float) -> np.ndarray:
    """-3 dB at the frequency, then 6 dB less per octave."""
    k = math.tan(math.pi * frequency / SAMPLE_RATE)
    return _first_order(sound, k / (1 + k), k / (1 + k), (1 - k) / (1 + k))


def high_shelf(sound: np.ndarray, frequency: float, gain_db: float) -> np.ndarray:
    """Low frequencies stay, high ones change by gain_db. At the frequency it is half of that."""
    if gain_db == 0:
        return sound
    k = math.tan(math.pi * frequency / SAMPLE_RATE)
    half = 10 ** (gain_db / 40)
    total = 1 / half + k
    return _first_order(sound, (half + k) / total, (k - half) / total, (1 / half - k) / total)


def shorter_tail(sound: np.ndarray, hold_ms: float, decay_ms: float) -> np.ndarray:
    """After hold_ms the sound fades out, by a factor of e in every decay_ms."""
    time = np.arange(len(sound)) * 1000 / SAMPLE_RATE
    return sound * np.exp(-np.maximum(0, time - hold_ms) / decay_ms)[:, None]


def _first_order(sound: np.ndarray, now: float, before: float, pole: float) -> np.ndarray:
    def channel(samples: np.ndarray) -> np.ndarray:
        fed = now * samples
        fed[1:] += before * samples[:-1]
        return np.fromiter(accumulate(fed.tolist(), lambda last, new: new + pole * last), float, len(fed))

    if sound.strides[1] == 0:  # A mono sound that is shown as stereo.
        return np.broadcast_to(channel(sound[:, 0])[:, None], sound.shape)
    return np.stack([channel(side) for side in sound.T], axis=1)
