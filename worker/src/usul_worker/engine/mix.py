"""From stems to a finished loop: levels, headroom and the master chain."""

from collections.abc import Mapping

import numpy as np

from usul_worker.engine import dsp
from usul_worker.loudness import loudness

CEILING_DB = -1.0  # True peak of a finished file.
KNEE = 0.7


def measured(loop: np.ndarray) -> float:
    """Loudness in LUFS. The loop is continued a little, to a length that is fast to measure."""
    return loudness(dsp.extended(loop, 0, 0)[0])


def at_loudness(stem: np.ndarray, lufs: float) -> np.ndarray:
    return stem * dsp.db(lufs - measured(stem))


def _soft_clip(samples: np.ndarray) -> np.ndarray:
    """Unchanged below the knee, rounded above it, never above 1."""
    result = samples.copy()
    over = np.abs(samples) > KNEE  # Few samples, and the only ones that need the tanh.
    loud = samples[over]
    result[over] = np.sign(loud) * (KNEE + (1 - KNEE) * np.tanh((np.abs(loud) - KNEE) / (1 - KNEE)))
    return result


def mono_bass(loop: np.ndarray, hz: float = 120) -> np.ndarray:
    """Removes what differs between the sides below `hz`."""
    mid, side = loop.mean(axis=1), (loop[:, 0] - loop[:, 1]) / 2
    side = dsp.filtered(side, dsp.high_pass(hz), dsp.high_pass(hz))
    return np.stack([mid + side, mid - side], axis=1)


def _prepared(premix: np.ndarray) -> np.ndarray:
    return mono_bass(dsp.filtered(premix, dsp.high_pass(25)))


def master(premix: np.ndarray, drive_db: float) -> np.ndarray:
    loop = _prepared(premix) * dsp.db(drive_db)
    loop = dsp.saturated(loop, _soft_clip)
    loop = dsp.limited(loop, dsp.db(CEILING_DB - 0.3))
    over = dsp.true_peak(loop) / dsp.db(CEILING_DB)
    return loop / over if over > 1 else loop


def drive_for(premix: np.ndarray, lufs: float, corrections: int = 1) -> float:
    """The gain before the master that gives this loudness. The limiter takes a part of every step back.

    The search runs without the oversampling and the true peak, which hardly move the loudness. Steps
    with the whole master correct what they do move.
    """
    base = _prepared(premix)
    drive = lufs - measured(premix)
    for _ in range(4):
        rough = dsp.limited(_soft_clip(base * dsp.db(drive)), dsp.db(CEILING_DB - 0.3))
        drive += lufs - measured(rough)
    for _ in range(corrections):
        drive += lufs - measured(master(premix, drive))
    return drive


def total(stems: Mapping[str, np.ndarray]) -> np.ndarray:
    return np.sum(list(stems.values()), axis=0)
