"""Numbers about kits and presets. They say nothing about how a beat sounds to a person."""

from collections.abc import Callable

import numpy as np

from usul_worker.beat.model import Beat, Stroke
from usul_worker.loudness import hit_loudness, loudness
from usul_worker.sampler import Sampler, sample_position
from usul_worker.wav import SAMPLE_RATE

MAIN_VELOCITY = 90  # Main strokes start here, everything below fills the space between them.
AFTER_KICK = (0.06, 0.25)  # Seconds after a hit: the attack of the kick is over, the dum still sounds.
DUM_BAND = (90, 400)  # Hz: fundamental and first overtones of every dum.


def stroke_levels(sampler: Sampler, beat: Beat) -> dict[Stroke, float]:
    """Mean loudness of the main hits of each stroke in LUFS, before the beat is brought to its peak."""
    return {
        stroke: float(np.mean([level + 20 * np.log10(gain) for level, gain in hits]))
        for stroke, hits in _main_hits(sampler, beat, hit_loudness).items()
    }


def dum_over_kick(sampler: Sampler, beat: Beat) -> float:
    """How far the dum is above the kick in its own band after the attack, in dB."""
    hits = _main_hits(sampler, beat, _band_power)
    dum, kick = (np.mean([p * gain**2 for p, gain in hits[each]]) for each in (Stroke.DUM, Stroke.KICK))
    return float(10 * np.log10(dum / kick))


def _band_power(sound: np.ndarray) -> float:
    first, last = (round(SAMPLE_RATE * second) for second in AFTER_KICK)
    part = np.zeros(last - first)
    cut = sound[first:last].mean(axis=1)
    part[: len(cut)] = cut
    spectrum = np.abs(np.fft.rfft(part * np.hanning(len(part)))) ** 2
    frequency = np.fft.rfftfreq(len(part), 1 / SAMPLE_RATE)
    return float(spectrum[(frequency >= DUM_BAND[0]) & (frequency <= DUM_BAND[1])].sum())


def file_numbers(sampler: Sampler, beat: Beat) -> dict[str, float]:
    """Peak in dBFS, loudness in LUFS, worst onset error in ms, and the step at the loop point.

    The step is compared with the largest step inside the beat. A click would be near 1 or above.
    """
    audio = sampler.render(beat)
    steps = np.abs(np.diff(np.concatenate([audio, audio[:1]]), axis=0)).max(axis=1)
    pattern = beat.audible
    errors = []
    begins: dict[int, int] = {}
    hits = list(sampler.hits(beat))
    for event, (_, sound, _, start) in zip(sorted(pattern.events, key=pattern.position), hits, strict=True):
        if id(sound) not in begins:
            size = np.abs(sound).max(axis=1)
            begins[id(sound)] = int(np.flatnonzero(size >= 0.1 * size.max())[0])
        errors.append(start + begins[id(sound)] - sample_position(pattern, pattern.position(event)))
    return {
        "peak": float(20 * np.log10(np.abs(audio).max())),
        "loudness": loudness(audio),
        "onset_ms": max(map(abs, errors)) * 1000 / SAMPLE_RATE,
        "loop_step": float(steps[-1] / steps[:-1].max()),
    }


def _main_hits(
    sampler: Sampler, beat: Beat, measure: Callable[[np.ndarray], float]
) -> dict[Stroke, list[tuple[float, float]]]:
    """For the main hits of each stroke: the measure of the sound, and the gain."""
    pattern = beat.audible
    events = sorted(pattern.events, key=pattern.position)
    hits = list(sampler.hits(beat))  # Keeps the sounds alive, so that their ids stay unique.
    known: dict[int, float] = {}
    result: dict[Stroke, list[tuple[float, float]]] = {}
    for event, (stroke, sound, gain, _) in zip(events, hits, strict=True):
        if event.velocity >= MAIN_VELOCITY:
            if id(sound) not in known:  # The same sound is measured once.
                known[id(sound)] = measure(sound)
            result.setdefault(stroke, []).append((known[id(sound)], gain))
    return result
