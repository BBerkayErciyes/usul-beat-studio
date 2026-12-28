"""Instruments that are computed: oscillators, the 808, pads, leads, textures, transitions and synth drums.

The numbers are start values. None of them has been judged by ear.
"""

from collections.abc import Sequence
from functools import cache
from itertools import pairwise

import numpy as np

from usul_worker.beat.song import Note
from usul_worker.engine import dsp
from usul_worker.engine.dsp import SR
from usul_worker.pitch import tuned

TABLE = 4096


def hz(pitch: float) -> float:
    return 440 * 2 ** ((pitch - 69) / 12)


def times(length: int) -> np.ndarray:
    return np.arange(length) / SR


def span(note: Note, per_tick: float) -> tuple[int, int]:
    """First frame and length of a note."""
    start = round(note.tick * per_tick * SR)
    return start, max(1, round((note.tick + note.length) * per_tick * SR) - start)


def level(note: Note) -> float:
    return (note.velocity / 127) ** 2


# Oscillators


@cache
def _table(shape: str, harmonics: int) -> np.ndarray:
    number = np.arange(1, harmonics + 1)
    amplitude = {
        "saw": 1 / number,
        "square": np.where(number % 2 == 1, 1 / number, 0),
        "triangle": np.where(number % 2 == 1, (-1.0) ** (number // 2) / number**2, 0),
    }[shape]
    spectrum = np.zeros(TABLE // 2 + 1, dtype=complex)
    spectrum[1 : harmonics + 1] = -0.5j * TABLE * amplitude
    table = np.fft.irfft(spectrum, TABLE)
    return np.append(table, table[0])


def cycles(frequency: np.ndarray, start: float = 0.0) -> np.ndarray:
    """The phase of an oscillator, counted in periods."""
    return start + (np.cumsum(frequency) - frequency[0]) / SR


def wave(shape: str, frequency: np.ndarray, start: float = 0.0) -> np.ndarray:
    """A wave with only the harmonics that fit below half the sample rate."""
    harmonics = int(np.clip(0.45 * SR / frequency.max(), 1, 1024))
    position = (cycles(frequency, start) % 1) * TABLE
    index = position.astype(np.int64)
    table = _table(shape, harmonics)
    return table[index] + (table[index + 1] - table[index]) * (position - index)


def circular_sine(frequency: np.ndarray) -> np.ndarray:
    """A tone over the whole loop. Its pitch is moved by a hair so that it ends where it started."""
    total = frequency.sum() / SR
    return np.sin(2 * np.pi * cycles(frequency * (round(total) / total)))


def lfo(length: int, periods: int, low: float, high: float, start: float = 0.0) -> np.ndarray:
    """A slow sine with a whole number of periods in the loop."""
    phase = 2 * np.pi * (periods * np.arange(length) / length + start)
    return low + (high - low) * (1 + np.sin(phase)) / 2


# 808


def bass(notes: Sequence[Note], length: int, per_tick: float, *, drive: float, top_hz: float) -> np.ndarray:
    """One voice. A slide note continues the phrase before it: same oscillator, no new attack."""
    phrases: list[list[Note]] = []
    for note in sorted(notes):
        if note.slide and phrases:
            phrases[-1].append(note)
        else:
            phrases.append([note])

    result = np.zeros(length)
    release = dsp.frames(0.02)
    for number, phrase in enumerate(phrases):
        start, _ = span(phrase[0], per_tick)
        last_start, last_length = span(phrase[-1], per_tick)
        total = last_start + last_length - start
        following = phrases[(number + 1) % len(phrases)][0]
        gap = (span(following, per_tick)[0] - start) % length or length
        total = min(total + release, gap)
        pitch = np.full(total, float(phrase[0].pitch))
        for before, note in pairwise(phrase):
            at = span(note, per_tick)[0] - start
            glide = min(dsp.frames(0.09), total - at)
            pitch[at:] = note.pitch
            pitch[at : at + glide] = before.pitch + (note.pitch - before.pitch) * (
                (1 - np.cos(np.linspace(0, np.pi, glide))) / 2
            )
        time = times(total)
        # A short drop from above gives the start its edge.
        phase = 2 * np.pi * cycles(hz(pitch) * (1 + 0.9 * np.exp(-time / 0.007)))
        tone = np.sin(phase) + 0.1 * np.sin(2 * phase)
        envelope = dsp.ramps(total, 0.004, release / SR) * (0.55 + 0.45 * np.exp(-time / 0.9))
        dsp.add(result, start, tone * envelope * level(phrase[0]) ** 0.5)

    bias = 0.12
    result = dsp.saturated(result, lambda x: np.tanh(drive * x + bias) - np.tanh(bias))
    return dsp.filtered(result, dsp.high_pass(28), dsp.low_pass(top_hz))


# Pads


def _voices(
    notes: Sequence[Note],
    length: int,
    per_tick: float,
    *,
    shape: str,
    cents: Sequence[float],
    attack: float,
    release: float,
    name: str,
) -> np.ndarray:
    """Several detuned oscillators per note, spread over the stereo field."""
    rng = dsp.random(name)
    result = np.zeros((length, 2))
    pans = np.linspace(-0.85, 0.85, len(cents))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(release)
        envelope = dsp.ramps(total, min(attack, held / SR), release) * level(note) / np.sqrt(len(cents))
        for cent, pan in zip(cents, rng.permutation(pans), strict=True):
            frequency = np.full(total, hz(note.pitch + cent / 100))
            voice = wave(shape, frequency, rng.random()) * envelope
            dsp.add(result, start, dsp.stereo(voice, float(pan)))
    return result


def pad_warm(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """Detuned saws behind a low pass that opens and closes slowly."""
    voices = _voices(
        notes, length, per_tick, shape="saw", cents=(-14, -7, 0, 6, 13), attack=0.7, release=1.6, name="pad"
    )
    return dsp.swept(voices, lfo(length, 1, 650, 2100, -0.25), lambda f: dsp.low_pass(f, 1.1))


def pad_glass(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """Soft, hollow tones with a slow FM shimmer."""
    result = np.zeros((length, 2))
    shimmer = lfo(length, 3, 0.2, 1.4)
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(1.8)
        envelope = dsp.ramps(total, min(1.0, held / SR), 1.8) * level(note)
        index = shimmer[(start + np.arange(total)) % length]
        for cent, pan in ((-6, -0.7), (7, 0.7)):
            phase = 2 * np.pi * hz(note.pitch + cent / 100) * times(total)
            tone = np.sin(phase + index * np.sin(2 * phase)) + 0.25 * np.sin(2 * phase + 0.5)
            dsp.add(result, start, dsp.stereo(tone * envelope, pan))
    return dsp.filtered(result, dsp.low_pass(3200))


def pad_hollow(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """Two detuned squares behind a resonant low pass."""
    voices = _voices(
        notes, length, per_tick, shape="square", cents=(-11, 9), attack=0.25, release=0.7, name="pad"
    )
    return dsp.swept(voices, lfo(length, 2, 500, 1600), lambda f: dsp.low_pass(f, 2.2))


def pad_wide(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A wall of saws through a moving band."""
    voices = _voices(
        notes,
        length,
        per_tick,
        shape="saw",
        cents=(-22, -13, -5, 4, 12, 21),
        attack=0.3,
        release=0.8,
        name="pad-wide",
    )
    return dsp.swept(voices, lfo(length, 4, 600, 2600), lambda f: dsp.band_pass(f, 0.8))


def gate(length: int, per_tick: float, ticks: Sequence[int], *, open_ticks: int) -> np.ndarray:
    """A gain of 0 outside the given steps, with short ramps so that nothing clicks."""
    result = np.zeros(length)
    for tick in ticks:
        start, held = span(Note(tick, open_ticks), per_tick)
        dsp.add(result, start, dsp.ramps(held, 0.004, 0.02))
    return np.minimum(result, 1)


# Melody


def bell(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """An FM tone that starts bright and rings out, two of them a few cents apart."""
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(0.9)
        time = times(total)
        envelope = dsp.ramps(total, 0.004, 0.5) * np.exp(-time / 0.8) * level(note)
        index = 0.25 + 1.7 * np.exp(-time / 0.18)
        for cent, pan in ((-4, -0.35), (5, 0.35)):
            phase = 2 * np.pi * hz(note.pitch + cent / 100) * time
            dsp.add(result, start, dsp.stereo(np.sin(phase + index * np.sin(2 * phase)) * envelope, pan))
    return result


def sampled(notes: Sequence[Note], length: int, per_tick: float, zones: dict[int, np.ndarray]) -> np.ndarray:
    """Recorded notes, each read a little faster or slower from the closest recording."""
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        root = min(zones, key=lambda pitch: (abs(pitch - note.pitch), pitch))
        sound = tuned(zones[root], note.pitch - root)[: held + dsp.frames(0.6)]
        dsp.add(result, start, sound * (dsp.ramps(len(sound), 0, 0.5) * level(note))[:, None])
    return dsp.filtered(result, dsp.low_pass(4200))


def lead(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """Detuned squares with a saw below, reduced to few bits."""
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(0.12)
        time = times(total)
        envelope = dsp.ramps(total, 0.005, 0.12) * (0.6 + 0.4 * np.exp(-time / 0.2)) * level(note)
        vibrato = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * time) * np.clip(time / 0.3, 0, 1)
        below = wave("saw", hz(note.pitch - 12) * vibrato) * 0.35
        for cent, pan in ((-9, -0.5), (10, 0.5)):
            tone = wave("square", hz(note.pitch + cent / 100) * vibrato, pan) + below
            dsp.add(result, start, dsp.stereo(tone * envelope, pan))
    top = np.abs(result).max() or 1
    steps = 40
    crushed = np.round(result / top * steps) / steps * top
    return dsp.filtered(crushed, dsp.low_pass(5200, 1.2), dsp.peak(1800, 3))


def metal(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """An inharmonic FM tone."""
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(0.2)
        time = times(total)
        envelope = dsp.ramps(total, 0.003, 0.2) * np.exp(-time / 0.45) * level(note)
        index = 0.6 + 3.5 * np.exp(-time / 0.1)
        for cent, pan in ((-7, -0.45), (8, 0.45)):
            phase = 2 * np.pi * hz(note.pitch + cent / 100) * time
            tone = np.sin(phase + index * np.sin(1.414 * phase))
            dsp.add(result, start, dsp.stereo(tone * envelope, pan))
    return dsp.filtered(result, dsp.low_pass(6500))


def breath(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A soft tone that swells in, with air around its pitch."""
    rng = dsp.random("breath")
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(0.5)
        time = times(total)
        envelope = dsp.ramps(total, 0.75 * held / SR, 0.5) * level(note)
        vibrato = 1 + 0.006 * np.sin(2 * np.pi * 4.8 * time) * np.clip(time / 0.4, 0, 1)
        frequency = hz(note.pitch) * vibrato
        tone = np.sin(2 * np.pi * cycles(frequency)) + 0.3 * wave("triangle", frequency * 2)
        air = dsp.filtered_once(rng.standard_normal(total), dsp.band_pass(hz(note.pitch) * 2, 12), tail=0)
        dsp.add(result, start, dsp.stereo((tone + 1.5 * air) * envelope, float(rng.uniform(-0.3, 0.3))))
    return result


def blips(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """Very short square tones that jump between the sides."""
    result = np.zeros((length, 2))
    for number, note in enumerate(sorted(notes)):
        start, _ = span(note, per_tick)
        total = dsp.frames(0.12)
        envelope = dsp.ramps(total, 0.002, 0.02) * np.exp(-times(total) / 0.03) * level(note)
        tone = wave("square", np.full(total, hz(note.pitch)))
        dsp.add(result, start, dsp.stereo(tone * envelope, 0.7 if number % 2 else -0.7))
    return dsp.filtered(result, dsp.low_pass(6000))


# Atmosphere and texture


def drone(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A low chord that never stops, dull and slowly breathing."""
    result = np.zeros((length, 2))
    for note in notes:
        for cent, pan, start in ((-5, -0.6, 0.0), (6, 0.6, 0.4)):
            tone = circular_sine(np.full(length, hz(note.pitch + cent / 100)))
            tone += 0.3 * circular_sine(np.full(length, 2 * hz(note.pitch - cent / 100)))
            tone += 0.15 * circular_sine(np.full(length, 3 * hz(note.pitch + cent / 100)))
            result += dsp.stereo(tone * lfo(length, 2, 0.55, 1.0, start) * level(note), pan)
    return dsp.filtered(result, dsp.low_pass(900))


def air(length: int, *, low: float, high: float, periods: int, q: float, name: str) -> np.ndarray:
    """Noise through a band that drifts, different on each side."""
    noise = dsp.random(name).standard_normal((length, 2))
    sides = [
        dsp.swept(noise[:, side], lfo(length, periods, low, high, side * 0.3), lambda f: dsp.band_pass(f, q))
        for side in range(2)
    ]
    return np.stack(sides, axis=1)


def ring(length: int) -> np.ndarray:
    """Two tones multiplied: metallic sidebands that move as one of the tones glides."""
    sides = []
    for side, carrier in enumerate((311.0, 313.0)):
        moving = 196 * 2 ** (lfo(length, 2, -5, 7, side * 0.25) / 12)
        product = circular_sine(np.full(length, carrier)) * circular_sine(moving)
        sides.append(product * lfo(length, 3, 0.1, 1.0, side * 0.5))
    return np.stack(sides, axis=1)


def vinyl(length: int) -> np.ndarray:
    """Crackle and hiss."""
    rng = dsp.random("vinyl")
    result = np.zeros((length, 2))
    for side in range(2):
        clicks = np.zeros(length)
        count = int(24 * length / SR)
        # Many quiet clicks and no loud one: a single loud click would set the headroom of the whole mix.
        strength = 0.15 + 0.35 * rng.random(count) ** 3
        clicks[rng.integers(0, length, count)] = strength * rng.choice((-1, 1), count)
        grain = rng.standard_normal(dsp.frames(0.0015)) * np.exp(-times(dsp.frames(0.0015)) / 0.0003)
        clicks = dsp.convolved(clicks, grain)
        hiss = dsp.filtered(rng.standard_normal(length), dsp.high_pass(3500), dsp.low_pass(11000))
        result[:, side] = dsp.filtered(clicks, dsp.high_pass(700), dsp.low_pass(7000)) + 0.015 * hiss
    return result


def radio(length: int, per_tick: float) -> np.ndarray:
    """Narrow noise that switches on and off in 16th notes, like a bad receiver."""
    rng = dsp.random("radio")
    noise = dsp.filtered(rng.standard_normal(length), dsp.band_pass(1700, 2.5))
    steps = int(length / SR / per_tick) // 120
    on = [step * 120 for step in range(steps) if rng.random() < 0.3]
    return dsp.stereo(noise * gate(length, per_tick, on, open_ticks=90))


# Transitions. Each returns a single sound that the caller places.


def riser(seconds: float) -> np.ndarray:
    """Noise and a tone that climb and get louder, ending abruptly."""
    total = dsp.frames(seconds)
    part = times(total) / seconds
    noise = dsp.random("riser").standard_normal((total, 2))
    swept = dsp.swept(noise, 250 * 2 ** (5 * part), lambda f: dsp.band_pass(f, 2))
    tone = wave("saw", 110 * 2 ** (2 * part))
    tone = dsp.swept(tone, 300 * 2 ** (4 * part), lambda f: dsp.low_pass(f))
    return (swept * 1.6 + dsp.stereo(tone * 0.25)) * (part**2 * dsp.ramps(total, 0.05, 0.01))[:, None]


def downlifter(seconds: float) -> np.ndarray:
    total = dsp.frames(seconds)
    part = times(total) / seconds
    noise = dsp.random("downlifter").standard_normal((total, 2))
    swept = dsp.swept(noise, 7000 * 2 ** (-5 * part), lambda f: dsp.band_pass(f, 1.5))
    return swept * (np.exp(-3 * part) * dsp.ramps(total, 0.005, 0.2))[:, None]


def impact(seconds: float = 1.6) -> np.ndarray:
    """A boom that falls in pitch, with a burst of dull noise."""
    total = dsp.frames(seconds)
    time = times(total)
    boom = np.sin(2 * np.pi * cycles(45 + 90 * np.exp(-time / 0.06))) * np.exp(-time / 0.35)
    burst = dsp.random("impact").standard_normal(total) * np.exp(-time / 0.18)
    burst = dsp.filtered_once(burst, dsp.low_pass(2500), tail=0)
    tone = np.tanh(2 * (boom + 0.7 * burst))
    return dsp.stereo(tone * dsp.ramps(total, 0.002, 0.2))


# Synthesized drums, the comparison to the samples


def _noise(name: str, total: int) -> np.ndarray:
    return dsp.random(name).standard_normal(total)


def synth_drum(sound: str) -> np.ndarray:
    """A computed stand-in for a sample of worker/sounds/, frames x 2 with a peak of 1."""
    kind = sound.split("-")[0]
    if kind == "kick":
        total = dsp.frames(0.45)
        time = times(total)
        bottom = 55 if sound == "kick-round" else 65
        body = np.sin(2 * np.pi * cycles(bottom + 130 * np.exp(-time / 0.022))) * np.exp(-time / 0.13)
        click = dsp.filtered_once(_noise(sound, total) * np.exp(-time / 0.002), dsp.high_pass(1500), tail=0)
        mono = np.tanh(1.6 * body) + 0.12 * click
    elif kind == "snare":
        total = dsp.frames(0.35)
        time = times(total)
        body = np.sin(2 * np.pi * cycles(185 + 60 * np.exp(-time / 0.015))) * np.exp(-time / 0.06)
        rattle = dsp.filtered_once(_noise(sound, total), dsp.high_pass(1400), dsp.low_pass(9000), tail=0)
        mono = body + 0.55 * rattle * np.exp(-time / 0.09)
    elif kind == "clap":
        total = dsp.frames(0.35)
        time = times(total)
        envelope = 0.6 * np.exp(-time / 0.11)
        for delay in (0.0, 0.011, 0.021):
            envelope += np.where(time >= delay, np.exp(-(time - delay) / 0.004), 0)
        mono = dsp.filtered_once(_noise(sound, total) * envelope, dsp.band_pass(1300, 0.9), tail=0)
    elif kind == "hat":
        # Six squares without a common period, as in analog drum machines.
        total = dsp.frames(0.35 if "open" in sound else 0.09)
        time = times(total)
        metallic = sum(wave("square", np.full(total, f)) for f in (205.3, 304.4, 369.6, 522.7, 540.0, 800.0))
        metallic = dsp.filtered_once(metallic, dsp.high_pass(7000), dsp.high_pass(7000), tail=0)
        mono = metallic * np.exp(-time / (0.12 if "open" in sound else 0.022))
    elif kind == "snap":
        total = dsp.frames(0.15)
        burst = _noise(sound, total) * np.exp(-times(total) / 0.018)
        mono = dsp.filtered_once(burst, dsp.band_pass(2300, 2), tail=0)
    else:
        total = dsp.frames(0.2)
        time = times(total)
        start = {"glitch-1": 900, "glitch-2": 1600, "glitch-3": 500}[sound]
        phase = 2 * np.pi * cycles(start * np.exp(-time / 0.08) + 60)
        mono = np.sin(phase + 2 * np.sin(2.7 * phase)) * np.exp(-time / 0.05)
    mono = mono * dsp.ramps(len(mono), 0.0005, 0.01)
    return dsp.stereo(mono / np.abs(mono).max())
