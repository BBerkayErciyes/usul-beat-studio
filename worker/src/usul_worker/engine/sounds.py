"""The CC0 sounds in worker/sounds/, made by tools/build_sound_set.py."""

from functools import cache
from pathlib import Path

import numpy as np

from usul_worker.wav import decode_wav

SOUNDS = Path(__file__).resolve().parents[3] / "sounds" / "draft"


@cache
def sound(name: str) -> np.ndarray:
    """Frames x 2 with a peak near 1."""
    samples = decode_wav((SOUNDS / f"{name}.wav").read_bytes())
    samples = np.repeat(samples, 2, axis=1) if samples.shape[1] == 1 else samples
    samples.setflags(write=False)
    return samples
