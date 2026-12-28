"""Tuning of a sound by reading it faster or slower. web/src/audio/pitch.ts has the same arithmetic."""

import numpy as np


def tuned(sound: np.ndarray, semitones: float) -> np.ndarray:
    """Cubic Hermite interpolation between the samples. A higher sound gets shorter."""
    if semitones == 0:
        return sound
    ratio = 2 ** (semitones / 12)
    last = len(sound) - 1
    position = np.arange(int(last / ratio) + 1) * ratio
    index = np.minimum(position.astype(np.int64), last)
    part = (position - index)[:, None]
    before, here, after, later = (sound[np.clip(index + step, 0, last)] for step in (-1, 0, 1, 2))
    slope = 0.5 * (after - before)
    curve = before - 2.5 * here + 2 * after - 0.5 * later
    end = 0.5 * (later - before) + 1.5 * (here - after)
    return ((end * part + curve) * part + slope) * part + here
