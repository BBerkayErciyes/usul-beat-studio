"""Loudness after ITU-R BS.1770: K weighting, mean square and gating. Used to compare kits fairly."""

from functools import lru_cache

import numpy as np

from usul_worker.wav import SAMPLE_RATE

# The two filters of the recommendation, given for 48 kHz. Only their frequency response is used, so they also
# fit another sample rate. (numerator, denominator)
_FILTERS = (
    ((1.53512485958697, -2.69169618940638, 1.19839281085285), (1.0, -1.69065929318241, 0.73248077421585)),
    ((1.0, -2.0, 1.0), (1.0, -1.99004745483398, 0.99007225036621)),
)
_BLOCK, _STEP = round(0.4 * SAMPLE_RATE), round(0.1 * SAMPLE_RATE)


def weighted(samples: np.ndarray) -> np.ndarray:
    """Frames x channels, filtered as the ear hears levels. The audio counts as a loop."""
    spectrum = np.fft.rfft(samples, axis=0) * _response(len(samples))[:, None]
    return np.fft.irfft(spectrum, len(samples), axis=0)


@lru_cache(maxsize=4)
def _response(length: int) -> np.ndarray:
    frequency = np.fft.rfftfreq(length, 1 / SAMPLE_RATE)
    z = np.exp(-2j * np.pi * frequency / 48_000)
    response = np.ones_like(z)
    for numerator, denominator in _FILTERS:
        response *= np.polyval(numerator[::-1], z) / np.polyval(denominator[::-1], z)
    response.setflags(write=False)
    return response


def loudness(samples: np.ndarray) -> float:
    """Integrated loudness in LUFS."""
    power = (weighted(samples) ** 2).sum(axis=1)
    total = np.concatenate([[0], np.cumsum(power)])
    starts = np.arange(0, max(len(power) - _BLOCK, 0) + 1, _STEP)
    blocks = (total[np.minimum(starts + _BLOCK, len(power))] - total[starts]) / _BLOCK
    blocks = blocks[_lufs(blocks) > -70]
    return float(_lufs(blocks[_lufs(blocks) > _lufs(blocks.mean()) - 10].mean()))


def _lufs(power: np.ndarray) -> np.ndarray:
    return -0.691 + 10 * np.log10(np.maximum(power, 1e-20))


def hit_loudness(sound: np.ndarray) -> float:
    """Loudness of one stroke in LUFS: its first 400 ms, one block of the recommendation."""
    # The filters look back only, so the rest of the stroke cannot change this block.
    padded = np.zeros((_BLOCK + 2 * SAMPLE_RATE, sound.shape[1]))
    padded[: min(len(sound), _BLOCK)] = sound[:_BLOCK]
    return float(_lufs((weighted(padded)[:_BLOCK] ** 2).sum() / _BLOCK))
