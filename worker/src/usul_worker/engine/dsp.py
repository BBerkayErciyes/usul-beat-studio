"""Signal processing of the render engine: numpy only, no loop over samples, see docs/adr/0015.

A buffer is one loop. Filters, reverb, delay, sidechain and limiter treat it as a circle: what rings past the
end is heard at the start. So the loop point needs no special handling. Buffers are frames, or frames x 2.
"""

import hashlib
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

import numpy as np

from usul_worker.wav import SAMPLE_RATE

SR = SAMPLE_RATE
# A second order filter: (b0, b1, b2), (a0, a1, a2).
Biquad = tuple[tuple[float, float, float], tuple[float, float, float]]


def db(value: float) -> float:
    return 10 ** (value / 20)


def frames(seconds: float) -> int:
    return round(seconds * SR)


def random(name: str) -> np.random.Generator:
    """The same name gives the same noise, so a change in one sound does not move another."""
    return np.random.default_rng(int.from_bytes(hashlib.sha256(name.encode()).digest()[:8], "little"))


def stereo(mono: np.ndarray, pan: float = 0.0) -> np.ndarray:
    """Constant power. -1 is left, 1 is right."""
    angle = (pan + 1) * np.pi / 4
    return np.stack([mono * np.cos(angle), mono * np.sin(angle)], axis=1) * np.sqrt(2)


def add(loop: np.ndarray, start: int, sound: np.ndarray) -> None:
    """Adds a sound at a frame. It continues at the start of the loop."""
    length = len(loop)
    for offset in range(0, len(sound), length):
        part = sound[offset : offset + length]
        first = (start + offset) % length
        room = length - first  # Two slices are much faster than an index for every frame.
        loop[first : first + len(part)] += part[:room]
        loop[: max(len(part) - room, 0)] += part[room:]


def ramps(length: int, attack: float, release: float) -> np.ndarray:
    """An envelope of 1 with a cosine at both ends."""
    envelope = np.ones(length)
    rise, fall = min(frames(attack), length), min(frames(release), length)
    if rise:
        envelope[:rise] *= (1 - np.cos(np.linspace(0, np.pi, rise))) / 2
    if fall:
        envelope[-fall:] *= (1 + np.cos(np.linspace(0, np.pi, fall))) / 2
    return envelope


# A transform is slow when the number of frames has a large prime factor, as many loop lengths have. So a loop
# is extended with its own continuation to a length that is fast, and the extension is cut off again.


@lru_cache(maxsize=1024)
def fast_length(length: int) -> int:
    """The next length whose prime factors are 2, 3 and 5."""
    best = 2 * length
    five = 1
    while five < best:
        three = five
        while three < best:
            candidate = three
            while candidate < length:
                candidate *= 2
            best = min(best, candidate)
            three *= 3
        five *= 5
    return best


def extended(loop: np.ndarray, before: int, after: int) -> tuple[np.ndarray, slice]:
    """The loop with its own end before it and its own start after it, and where the loop itself lies.

    The result has a length that is fast to transform, so there is at least as much after the loop as asked.
    """
    length = len(loop)
    size = fast_length(before + length + after)
    first = -before % length
    pieces = [loop[first:]] if first else []
    have = length - first if first else 0
    while have < size:
        pieces.append(loop[: size - have])
        have += len(pieces[-1])
    return np.concatenate(pieces)[:size], slice(before, before + length)


# Filters. The coefficients are those of the Audio EQ Cookbook by Robert Bristow-Johnson.


def _cookbook(hz: float, q: float) -> tuple[float, float]:
    omega = 2 * np.pi * min(hz, 0.49 * SR) / SR
    return np.cos(omega), np.sin(omega) / (2 * q)


def low_pass(hz: float, q: float = 0.707) -> Biquad:
    c, alpha = _cookbook(hz, q)
    return ((1 - c) / 2, 1 - c, (1 - c) / 2), (1 + alpha, -2 * c, 1 - alpha)


def high_pass(hz: float, q: float = 0.707) -> Biquad:
    c, alpha = _cookbook(hz, q)
    return ((1 + c) / 2, -(1 + c), (1 + c) / 2), (1 + alpha, -2 * c, 1 - alpha)


def band_pass(hz: float, q: float) -> Biquad:
    c, alpha = _cookbook(hz, q)
    return (alpha, 0.0, -alpha), (1 + alpha, -2 * c, 1 - alpha)


def peak(hz: float, gain_db: float, q: float = 1.0) -> Biquad:
    c, alpha = _cookbook(hz, q)
    a = 10 ** (gain_db / 40)
    return (1 + alpha * a, -2 * c, 1 - alpha * a), (1 + alpha / a, -2 * c, 1 - alpha / a)


# The caches are small: an entry of a whole loop takes several megabytes, and a browser has little memory.


@lru_cache(maxsize=3)
def _unit_circle(length: int) -> np.ndarray:
    """z^-1 at the frequencies of a real transform of this length."""
    return np.exp(-2j * np.pi * np.arange(length // 2 + 1) / length)


@lru_cache(maxsize=6)
def _response(biquads: tuple[Biquad, ...], length: int) -> np.ndarray:
    z = _unit_circle(length)
    result = np.ones_like(z)
    for (b0, b1, b2), (a0, a1, a2) in biquads:
        result *= (b0 + z * (b1 + z * b2)) / (a0 + z * (a1 + z * a2))
    result.setflags(write=False)
    return result


# Half a second is far more than any of these filters remembers.
MEMORY = frames(0.5)


def _spread(response: np.ndarray, signal: np.ndarray) -> np.ndarray:
    return response if signal.ndim == 1 else response[:, None]


def filtered(loop: np.ndarray, *biquads: Biquad) -> np.ndarray:
    """What these filters give after the loop has been running for a while, phase included."""
    long, inside = extended(loop, MEMORY, 0)
    spectrum = np.fft.rfft(long, axis=0)
    spectrum *= _spread(_response(biquads, len(long)), loop)
    return np.fft.irfft(spectrum, len(long), axis=0)[inside]


def filtered_once(sound: np.ndarray, *biquads: Biquad, tail: float = 0.3) -> np.ndarray:
    """For a single sound: silence follows it, so nothing comes back at its start."""
    padding = [(0, frames(tail))] + [(0, 0)] * (sound.ndim - 1)
    return filtered(np.pad(sound, padding), *biquads)


def swept(loop: np.ndarray, hz: np.ndarray, biquad: Callable[[float], Biquad]) -> np.ndarray:
    """A filter whose frequency moves: blocks of 46 ms that overlap, without a phase of their own."""
    block, hop, chunk = 2048, 512, 128
    size, length = 2 * block, len(loop)
    window = np.hanning(block + 1)[:-1]
    starts = np.arange(0, length, hop)
    signal = loop if loop.ndim == 2 else loop[:, None]
    result = np.zeros(signal.shape)
    weight = np.zeros(length)
    z = _unit_circle(size)
    for first in range(0, len(starts), chunk):
        part = starts[first : first + chunk]
        inside = (part[:, None] + np.arange(block)) % length
        padded = np.zeros((len(part), size, signal.shape[1]))
        padded[:, block // 2 : block // 2 + block] = signal[inside] * window[:, None]
        coefficients = np.array([biquad(float(hz[(s + block // 2) % length])) for s in part])
        b, a = coefficients[:, 0], coefficients[:, 1]
        gains = np.abs(
            (b[:, 0:1] + z * (b[:, 1:2] + z * b[:, 2:3])) / (a[:, 0:1] + z * (a[:, 1:2] + z * a[:, 2:3]))
        )
        sounds = np.fft.irfft(np.fft.rfft(padded, axis=1) * gains[:, :, None], size, axis=1)
        outside = ((part[:, None] - block // 2 + np.arange(size)) % length).ravel()
        for channel in range(signal.shape[1]):
            result[:, channel] += np.bincount(outside, sounds[:, :, channel].ravel(), length)
        weight += np.bincount(inside.ravel(), np.broadcast_to(window, inside.shape).ravel(), length)
    result /= np.maximum(weight, 1e-9)[:, None]
    return result if loop.ndim == 2 else result[:, 0]


# Four times the sample rate, for curves that make new harmonics and for the peaks between the samples. A
# short interpolation filter has a fixed reach, so this is exact on a loop of any length.

REACH = 32  # Frames on each side.


@lru_cache(maxsize=6)
def _kernel(offset: float, size: int) -> np.ndarray:
    """The spectrum of the filter that reads a signal `offset` frames later."""
    steps = np.arange(-REACH, REACH + 1)
    distance = steps - offset
    window = np.i0(8 * np.sqrt(np.clip(1 - (distance / (REACH + 1)) ** 2, 0, None))) / np.i0(8)
    kernel = np.zeros(size)
    kernel[-steps % size] = np.sinc(distance) * window
    spectrum = np.fft.rfft(kernel)
    spectrum.setflags(write=False)
    return spectrum


# Threads for the three offsets. The transforms of numpy run beside each other, and the results are put
# together in a fixed order. 1 where there are no threads, as in a browser.
threads = 1


def _each[T](function: Callable[[float], T], offsets: Sequence[float]) -> Iterator[T]:
    if threads == 1:
        yield from map(function, offsets)
        return
    with ThreadPoolExecutor(threads) as pool:
        yield from pool.map(function, offsets)


def _between(loop: np.ndarray) -> Callable[[float], np.ndarray]:
    """Reads the loop at an offset, between -1 and 1, after each of its frames. One forward transform."""
    long, inside = extended(loop, REACH, REACH)
    spectrum = np.fft.rfft(long, axis=0)

    def at(offset: float) -> np.ndarray:
        shifted = spectrum * _spread(_kernel(offset, len(long)), loop)
        return np.fft.irfft(shifted, len(long), axis=0)[inside]

    return at


QUARTERS = (0.25, 0.5, 0.75)


def saturated(loop: np.ndarray, curve: Callable[[np.ndarray], np.ndarray]) -> np.ndarray:
    """The curve at four times the rate, so that its harmonics above the band do not fold back into it."""
    result = curve(loop)
    at = _between(loop)

    def shifted_back(quarter: float) -> np.ndarray:
        long, _ = extended(curve(at(quarter)), REACH, REACH)
        return np.fft.rfft(long, axis=0) * _spread(_kernel(-quarter, len(long)), loop)

    # The three shifts back are summed as spectra, so that they share one inverse transform.
    back = sum(_each(shifted_back, QUARTERS))
    size = fast_length(len(loop) + 2 * REACH)
    return (result + np.fft.irfft(back, size, axis=0)[REACH : REACH + len(loop)]) / 4


def impulse(seconds: float, *, predelay: float, name: str) -> np.ndarray:
    """A generated room: noise that dies by 60 dB in `seconds`, the highs twice as fast."""
    length = frames(seconds)
    noise = random(name).standard_normal((length, 2))
    time = np.arange(length)[:, None] / SR
    low = filtered_once(noise, low_pass(500), tail=0)
    high = filtered_once(noise, high_pass(4000), tail=0)
    mid = noise - low - high
    room = (low + mid) * 10 ** (-3 * time / seconds) + high * 10 ** (-6 * time / seconds)
    room *= ramps(length, 0.012, 0.2)[:, None]
    room = np.concatenate([np.zeros((frames(predelay), 2)), room])
    return room / np.sqrt((room**2).sum(axis=0))


@lru_cache(maxsize=2)
def _spectrum(kernel: bytes, channels: int, size: int) -> np.ndarray:
    """The rooms are used by many layers, so their spectra are kept."""
    samples = np.frombuffer(kernel)
    return np.fft.rfft(samples.reshape(-1, channels) if channels else samples, size, axis=0)


def convolved(loop: np.ndarray, kernel: np.ndarray, *biquads: Biquad) -> np.ndarray:
    """The loop, running for ever, through the kernel and then the filters.

    A mono loop, a kernel of frames or frames x 2.
    """
    long, inside = extended(loop, len(kernel) + (MEMORY if biquads else 0), 0)
    channels = kernel.shape[1] if kernel.ndim == 2 else 0
    spectrum = np.fft.rfft(long)
    if channels:
        spectrum = spectrum[:, None]
    spectrum = spectrum * _spectrum(np.ascontiguousarray(kernel, float).tobytes(), channels, len(long))
    if biquads:  # In the same transform as the convolution.
        spectrum *= _spread(_response(biquads, len(long)), spectrum)
    return np.fft.irfft(spectrum, len(long), axis=0)[inside]


def reverb(loop: np.ndarray, room: np.ndarray, *biquads: Biquad) -> np.ndarray:
    """Frames x 2. Only the reverberation, without the sound itself."""
    return convolved(loop.mean(axis=1), room, *biquads)


def echo(loop: np.ndarray, seconds: float, *, feedback: float, hz: float, taps: int = 6) -> np.ndarray:
    """Repeats that swap sides and get duller. Only the repeats. Frames x 2."""
    delay = frames(seconds)
    long, inside = extended(loop, taps * delay + MEMORY, 0)
    spectrum = np.fft.rfft(long, axis=0)
    step = _response((low_pass(hz),), len(long))
    later = np.exp(-2j * np.pi * np.arange(len(step)) * (delay / len(long)))
    # The sum of the odd repeats, which come from the other side, and of the even ones.
    odd, even = 0, 0
    repeat = np.ones_like(step)
    for number in range(1, taps + 1):
        repeat = repeat * step * later
        if number % 2:
            odd = odd + repeat * feedback ** (number - 1)
        else:
            even = even + repeat * feedback ** (number - 1)
    result = spectrum[:, ::-1] * odd[:, None] + spectrum * even[:, None]
    return np.fft.irfft(result, len(long), axis=0)[inside]


# Dynamics. Reductions are positive numbers of dB.


def released(reduction: np.ndarray, db_per_second: float) -> np.ndarray:
    """A reduction that falls back at a fixed speed: the largest of reduction[j] - speed * (i - j)."""
    ramp = np.arange(2 * len(reduction)) * (db_per_second / SR)
    held = np.maximum.accumulate(np.tile(reduction, 2) + ramp) - ramp
    return held[len(reduction) :]


def moving_average(loop: np.ndarray, length: int) -> np.ndarray:
    """The mean of each frame and the `length - 1` before it."""
    total = np.cumsum(np.concatenate([[0.0], loop[-length:], loop]))
    return (total[length + 1 :] - total[1 : len(loop) + 1]) / length


def duck(length: int, hits: Sequence[int], *, depth_db: float, hold: float, release: float) -> np.ndarray:
    """The gain of a track that makes room at each hit. It is down when the hit starts, not after it."""
    attack = frames(0.003)
    reduction = np.zeros(length)
    for hit in hits:
        reduction[(hit + np.arange(-attack, frames(hold))) % length] = depth_db
    reduction = moving_average(released(reduction, depth_db / release), attack)
    return 10 ** (-reduction / 20)


def limited(
    loop: np.ndarray, ceiling: float, *, look: float = 0.004, db_per_second: float = 50
) -> np.ndarray:
    """Turns the level down before a peak arrives. No sample ends above the ceiling."""
    ahead = frames(look)
    loudest = np.abs(loop).max(axis=1)
    needed = np.maximum(0, 20 * np.log10(np.maximum(loudest, 1e-9) / ceiling))
    held, covered = needed, 1
    while covered < ahead:  # The largest of the next `ahead` frames, by doubling.
        step = min(covered, ahead - covered)
        held = np.maximum(held, np.roll(held, -step))
        covered += step
    reduction = moving_average(released(held, db_per_second), ahead)
    return loop * 10 ** (-reduction / 20)[:, None]


def true_peak(loop: np.ndarray) -> float:
    """The largest value at four times the rate."""
    at = _between(loop)
    return float(max(np.abs(loop).max(), *_each(lambda offset: np.abs(at(offset)).max(), QUARTERS)))
