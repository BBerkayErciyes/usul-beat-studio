"""Instruments that are computed: oscillators, the 808, pads, melody voices, textures, transitions and drums.

The numbers are start values. See docs/design/rap-beat-maker.md for what has been judged by ear.
"""

from collections.abc import Iterator, Sequence
from dataclasses import dataclass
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
    position = cycles(frequency, start)
    position *= TABLE
    index = position.astype(np.int64)  # Never negative: the phase starts at 0 or above and only grows.
    position -= index
    index &= TABLE - 1  # The whole periods fall away, much faster than a modulo of floats.
    table = _table(shape, harmonics)
    low = table[index]
    return low + (table[index + 1] - low) * position


def stereo_wave(
    shape: str, frequency: float, length: int, cents: Sequence[float], width: float
) -> np.ndarray:
    """Detuned copies of a wave, spread from one side to the other. Frames x 2."""
    result = np.zeros((length, 2))
    for number, cent in enumerate(cents):
        pan = width * (2 * number / max(len(cents) - 1, 1) - 1)
        steady = np.full(length, frequency * 2 ** (cent / 1200))
        result += dsp.stereo(wave(shape, steady, 0.31 * number % 1), pan) / np.sqrt(len(cents))
    return result


def circular_sine(frequency: np.ndarray) -> np.ndarray:
    """A tone over the whole loop. Its pitch is moved by a hair so that it ends where it started."""
    total = frequency.sum() / SR
    return np.sin(2 * np.pi * cycles(frequency * (round(total) / total)))


def lfo(length: int, periods: int, low: float, high: float, start: float = 0.0) -> np.ndarray:
    """A slow sine with a whole number of periods in the loop."""
    phase = 2 * np.pi * (periods * np.arange(length) / length + start)
    return low + (high - low) * (1 + np.sin(phase)) / 2


# 808


@dataclass(frozen=True)
class Phrase:
    """Bass notes that are played in one breath: the first one, and those that it slides to."""

    start: int
    pitch: np.ndarray  # Frame by frame, up to the end of its release.
    level: float


BASS_RELEASE = 0.02


def phrases_of(notes: Sequence[Note], length: int, per_tick: float, glide_seconds: float) -> Iterator[Phrase]:
    phrases: list[list[Note]] = []
    for note in sorted(notes):
        if note.slide and phrases:
            phrases[-1].append(note)
        else:
            phrases.append([note])
    for number, phrase in enumerate(phrases):
        start, _ = span(phrase[0], per_tick)
        last_start, last_length = span(phrase[-1], per_tick)
        total = last_start + last_length - start
        following = phrases[(number + 1) % len(phrases)][0]
        gap = (span(following, per_tick)[0] - start) % length or length
        total = min(total + dsp.frames(BASS_RELEASE), gap)
        pitch = np.full(total, float(phrase[0].pitch))
        for before, note in pairwise(phrase):
            at = span(note, per_tick)[0] - start
            glide = min(dsp.frames(glide_seconds), total - at)
            pitch[at:] = note.pitch
            pitch[at : at + glide] = before.pitch + (note.pitch - before.pitch) * (
                (1 - np.cos(np.linspace(0, np.pi, glide))) / 2
            )
        yield Phrase(start, pitch, level(phrase[0]))


def bass(
    notes: Sequence[Note],
    length: int,
    per_tick: float,
    *,
    drive: float,
    top_hz: float,
    decay: float = 0.9,
    sustain: float = 0.55,
    drop: float = 0.9,
    glide_seconds: float = 0.09,
) -> np.ndarray:
    """One voice. A slide note continues the phrase before it: same oscillator, no new attack.

    The level falls with `decay` seconds towards `sustain`. `drop` is how far above its note the pitch starts.
    """
    result = np.zeros(length)
    for phrase in phrases_of(notes, length, per_tick, glide_seconds):
        pitch, total = phrase.pitch, len(phrase.pitch)
        time = times(total)
        # A short drop from above gives the start its edge.
        phase = 2 * np.pi * cycles(hz(pitch) * (1 + drop * np.exp(-time / 0.007)))
        tone = np.sin(phase) + 0.1 * np.sin(2 * phase)
        envelope = dsp.ramps(total, 0.004, dsp.frames(BASS_RELEASE) / SR)
        envelope = envelope * (sustain + (1 - sustain) * np.exp(-time / decay))
        dsp.add(result, phrase.start, tone * envelope * phrase.level**0.5)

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
    read: dict[int, np.ndarray] = {}
    for note in notes:
        start, held = span(note, per_tick)
        root = min(zones, key=lambda pitch: (abs(pitch - note.pitch), pitch))
        if note.pitch not in read:
            read[note.pitch] = tuned(zones[root], note.pitch - root)
        sound = read[note.pitch][: held + dsp.frames(0.6)]
        dsp.add(result, start, sound * (dsp.ramps(len(sound), 0, 0.5) * level(note))[:, None])
    return dsp.filtered(result, dsp.low_pass(4200))


def glass(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A clean, soft tone with a slow vibrato, for the line that answers the melody."""
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(0.45)
        time = times(total)
        envelope = dsp.ramps(total, min(0.09, held / SR), 0.45) * level(note)
        vibrato = 1 + 0.005 * np.sin(2 * np.pi * 5 * time) * np.clip((time - 0.15) / 0.3, 0, 1)
        for cent, pan in ((-6, -0.4), (7, 0.4)):
            frequency = hz(note.pitch + cent / 100) * vibrato
            tone = np.sin(2 * np.pi * cycles(frequency)) + 0.35 * wave("triangle", frequency)
            tone += 0.12 * np.sin(4 * np.pi * cycles(frequency))
            dsp.add(result, start, dsp.stereo(tone * envelope, pan))
    return result


def pluck(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A soft string: harmonics that die away, the high ones first."""
    result = np.zeros((length, 2))
    total = dsp.frames(0.9)
    time = times(total)
    envelope = dsp.ramps(total, 0.004, 0.2)
    for number, note in enumerate(sorted(notes)):
        start, _ = span(note, per_tick)
        tone = sum(
            np.sin(2 * np.pi * harmonic * hz(note.pitch) * time)
            / harmonic**1.3
            * np.exp(-time * (2.5 + 2.2 * harmonic))
            for harmonic in range(1, 9)
        )
        dsp.add(result, start, dsp.stereo(tone * envelope * level(note), 0.45 if number % 2 else -0.45))
    return dsp.filtered(result, dsp.low_pass(2600))


def brass(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A low, heavy stab: saws whose brightness jumps up and falls, then saturated."""
    rng = dsp.random("brass")
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(0.25)
        time = times(total)
        voices = np.zeros((total, 2))
        for cent, pan in ((-11, -0.7), (0, 0.0), (12, 0.7)):
            frequency = np.full(total, hz(note.pitch + cent / 100))
            voices += dsp.stereo(wave("saw", frequency, rng.random()), pan)
        voices += dsp.stereo(wave("saw", np.full(total, hz(note.pitch - 12)), rng.random()))
        dull = dsp.filtered_once(voices, dsp.low_pass(420), tail=0)
        bright = dsp.filtered_once(voices, dsp.low_pass(2100, 1.2), tail=0)
        opening = np.clip(time / 0.05, 0, 1) * (0.25 + 0.75 * np.exp(-time / 0.45))
        tone = np.tanh(1.3 * (dull + (bright - dull) * opening[:, None]))
        dsp.add(result, start, tone * (dsp.ramps(total, 0.02, 0.25) * level(note))[:, None])
    return result


def strings(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """Low bowed strings that swell and shake, many voices that are never quite in tune."""
    rng = dsp.random("strings")
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(0.5)
        time = times(total)
        envelope = dsp.ramps(total, 0.6 * held / SR, 0.5) * level(note) / 3
        shake = 0.78 + 0.22 * np.sin(2 * np.pi * 7.3 * time)
        for cent, pan in ((-17, -0.8), (-9, 0.5), (-2, -0.2), (4, 0.2), (11, -0.5), (19, 0.8)):
            drift = 1 + 0.004 * np.sin(2 * np.pi * (0.4 + rng.random()) * time + 6.3 * rng.random())
            voice = wave("saw", hz(note.pitch + cent / 100) * drift, rng.random())
            dsp.add(result, start, dsp.stereo(voice * envelope * shake, pan))
    return dsp.filtered(result, dsp.low_pass(1500), dsp.peak(420, 4))


def groan(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """Bowed metal: the uneven partials of a bar, swelling slowly, each pair beating."""
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(0.6)
        time = times(total)
        tone = np.zeros((total, 2))
        for number, ratio in enumerate((1.0, 2.76, 5.40, 8.93)):
            swell = dsp.ramps(total, (0.5 + 0.15 * number) * held / SR, 0.6) / (number + 1) ** 1.2
            for side, cent in enumerate((-9, 11)):
                frequency = hz(note.pitch + cent / 100) * ratio
                wobble = 0.9 * np.sin(2 * np.pi * (1.3 + 0.4 * number) * time + side)
                tone[:, side] += np.sin(2 * np.pi * frequency * time + wobble) * swell
        dsp.add(result, start, np.tanh(1.5 * tone) * level(note))
    return dsp.filtered(result, dsp.low_pass(2600))


def growl(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A very low saw behind a narrow filter that moves up and back: a slow scrape."""
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        time = times(held)
        saw = wave("saw", np.full(held, hz(note.pitch))) * (0.75 + 0.25 * np.sin(2 * np.pi * 11 * time))
        sweep = 180 * 2 ** (2.6 * np.sin(np.pi * np.arange(held) / held) ** 2)
        tone = np.tanh(2.5 * dsp.swept(saw, sweep, lambda f: dsp.band_pass(f, 5)))
        dsp.add(result, start, dsp.stereo(tone * dsp.ramps(held, 0.3 * held / SR, 0.15) * level(note)))
    return result


def choir(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A dark pad with the two resonances of a closed vowel. No recorded voice."""
    voices = _voices(
        notes, length, per_tick, shape="saw", cents=(-13, -4, 5, 14), attack=0.6, release=1.2, name="choir"
    )
    return (
        dsp.filtered(voices, dsp.band_pass(420, 4))
        + 0.6 * dsp.filtered(voices, dsp.band_pass(780, 6))
        + 0.25 * dsp.filtered(voices, dsp.low_pass(300))
    )


def horns(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """Low horns that swell slowly: the brass without its attack."""
    voices = _voices(
        notes, length, per_tick, shape="saw", cents=(-8, -2, 3, 9), attack=0.8, release=0.9, name="horns"
    )
    dark = dsp.filtered(voices, dsp.low_pass(700), dsp.peak(330, 4))
    return np.tanh(1.6 * dark)


def spiccato(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """Low strings, bowed short: a soft bite, then gone."""
    rng = dsp.random("spiccato")
    result = np.zeros((length, 2))
    total = dsp.frames(0.32)
    time = times(total)
    envelope = dsp.ramps(total, 0.012, 0.1) * np.exp(-time / 0.11)
    for note in notes:
        start, _ = span(note, per_tick)
        for cent, pan in ((-12, -0.7), (-3, 0.3), (5, -0.3), (13, 0.7)):
            voice = wave("saw", np.full(total, hz(note.pitch + cent / 100)), rng.random())
            dsp.add(result, start, dsp.stereo(voice * envelope * level(note) / 2, pan))
    return dsp.filtered(result, dsp.low_pass(1300), dsp.peak(300, 3))


def chant(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """The dark choir in short, heavy syllables. Filtered saws, no recorded voice."""
    voices = _voices(
        notes, length, per_tick, shape="saw", cents=(-16, -6, 4, 15), attack=0.05, release=0.22, name="chant"
    )
    vowel = (
        dsp.filtered(voices, dsp.band_pass(480, 3))
        + 0.55 * dsp.filtered(voices, dsp.band_pass(930, 5))
        + 0.4 * dsp.filtered(voices, dsp.low_pass(260))
    )
    return np.tanh(1.8 * vowel)


# Ratio to the note, level, seconds until it has died away to a third.
TOLL = (
    (0.5, 0.6, 2.2),
    (1.0, 1.0, 1.6),
    (1.19, 0.5, 1.1),
    (1.5, 0.35, 0.9),
    (2.0, 0.4, 0.7),
    (2.74, 0.18, 0.4),
)


def toll(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A large, low bell, struck with something soft."""
    result = np.zeros((length, 2))
    total = dsp.frames(3.2)
    time = times(total)
    ends = dsp.ramps(total, 0.012, 0.8)
    for note in notes:
        start, _ = span(note, per_tick)
        for number, (ratio, strength, decay) in enumerate(TOLL):
            for side, cent in enumerate((-3, 4)):
                phase = 2 * np.pi * hz(note.pitch + cent / 100) * ratio * time + number
                tone = np.sin(phase) * strength * np.exp(-time / decay) * ends * level(note)
                dsp.add(result, start, dsp.stereo(tone, (-0.5, 0.5)[side]))
    return dsp.filtered(result, dsp.low_pass(1800))


def tape_stop(loop: np.ndarray, start: int, total: int) -> np.ndarray:
    """From `start`, the loop is read more and more slowly until it stands still."""
    time = np.arange(total)
    at = start + time - time**2 / (2 * total)
    index = np.floor(at).astype(np.int64)
    part = (at - index)[:, None]
    slowed = loop[index % len(loop)] * (1 - part) + loop[(index + 1) % len(loop)] * part
    result = loop.copy()
    result[(start + time) % len(loop)] = slowed * dsp.ramps(total, 0, 0.3 * total / SR)[:, None]
    return result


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


def haze(notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """A chord as if through a fog: pure tones that come and go slowly, each pair a little apart. No noise."""
    result = np.zeros((length, 2))
    for number, note in enumerate(notes):
        start, held = span(note, per_tick)
        total = held + dsp.frames(1.6)
        time = times(total)
        envelope = dsp.ramps(total, min(1.2, 0.5 * held / SR), 1.6) * level(note)
        for cent, pan in ((-4, -0.7), (4, 0.7)):
            pitch = hz(note.pitch + cent / 100)
            slow = 0.75 + 0.25 * np.sin(2 * np.pi * 0.21 * time + number + pan)
            tone = np.sin(2 * np.pi * pitch * time) + 0.22 * np.sin(4 * np.pi * pitch * time + pan)
            dsp.add(result, start, dsp.stereo(tone * slow * envelope, pan))
    return dsp.filtered(result, dsp.low_pass(2400))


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


# Transitions. Each returns a single sound that the caller places.


def impact(seconds: float = 1.6, bottom_hz: float = 42) -> np.ndarray:
    """A boom that falls in pitch to `bottom_hz`."""
    total = dsp.frames(seconds)
    time = times(total)
    boom = np.sin(2 * np.pi * cycles(bottom_hz + 90 * np.exp(-time / 0.06))) * np.exp(-time / 0.4)
    return dsp.stereo(np.tanh(2.5 * boom) * dsp.ramps(total, 0.002, 0.2))


def riser(seconds: float, pitch: int) -> np.ndarray:
    """Saws that climb an octave and open up, to lead into a section. No noise."""
    total = dsp.frames(seconds)
    part = np.arange(total) / total
    result = np.zeros((total, 2))
    for cent, pan, start in ((-12, -0.8, 0.0), (0, 0.0, 0.3), (13, 0.8, 0.6)):
        frequency = hz(pitch + cent / 100) * 2 ** (part**2)
        result += dsp.stereo(wave("saw", frequency, start), pan)
    dull = dsp.filtered_once(result, dsp.low_pass(350), tail=0)
    bright = dsp.filtered_once(result, dsp.low_pass(3200), tail=0)
    result = dull + (bright - dull) * (part**3)[:, None]
    result *= (part**2 * dsp.ramps(total, 0, 0.02))[:, None]
    return result / np.abs(result).max()


# Synthesized drums

# Hz at the end, Hz of the drop above it, seconds of the drop and of the decay, saturation, click level.
KICKS = {
    "kick-round": (55, 130, 0.022, 0.13, 1.6, 0.12),
    "kick-deep": (46, 120, 0.030, 0.17, 1.5, 0.07),
    "kick-punch": (60, 190, 0.014, 0.10, 2.2, 0.20),
    "kick-long": (50, 100, 0.022, 0.24, 1.8, 0.10),
    "kick-knock": (84, 260, 0.008, 0.045, 2.6, 0.40),
    "kick-boom": (40, 75, 0.045, 0.40, 1.3, 0.0),
    "kick-crunch": (56, 170, 0.020, 0.13, 6.0, 0.28),
    "kick-thud": (64, 55, 0.030, 0.095, 1.4, 0.03),
    "kick-tight": (74, 150, 0.011, 0.065, 2.2, 0.30),
    "kick-sub": (37, 45, 0.050, 0.50, 1.1, 0.0),
    "kick-dirt": (49, 150, 0.024, 0.21, 10.0, 0.16),
    "kick-rubber": (57, 250, 0.034, 0.15, 1.7, 0.04),
    "kick-tape": (52, 90, 0.026, 0.16, 3.6, 0.05),
    "kick-stomp": (44, 210, 0.016, 0.26, 4.0, 0.22),
}
# Hz of the body, Hz of its drop, its decay, level of the rattle, its band, its decay.
SNARES = {
    "snare-dry": (185, 60, 0.060, 0.55, 1400, 9000, 0.09),
    "snare-low": (160, 50, 0.080, 0.50, 900, 7000, 0.11),
    "snare-tight": (215, 70, 0.040, 0.60, 1800, 9500, 0.055),
    "snare-crisp": (195, 60, 0.050, 0.80, 2500, 11000, 0.10),
    "snare-fat": (128, 45, 0.140, 0.90, 400, 4200, 0.19),
    "snare-snap": (250, 95, 0.032, 0.75, 2300, 10500, 0.065),
    "snare-ring": (208, 30, 0.170, 0.40, 1600, 8500, 0.10),
    "snare-dusty": (172, 40, 0.070, 0.85, 500, 4800, 0.13),
    "snare-paper": (230, 40, 0.025, 1.10, 1100, 3600, 0.06),
}
# Seconds after the first hand, decay of the room, middle and width of the band.
CLAPS = {
    "clap-tight": ((0.0, 0.008), 0.055, 1700, 1.0),
    "clap-room": ((0.0, 0.013, 0.024, 0.037), 0.20, 1050, 0.8),
    "clap-tape": ((0.0, 0.010, 0.019), 0.10, 900, 1.3),
}
# Seconds, decay, high pass, low pass or 0, factor on the frequencies of the six oscillators.
HATS = {
    "hat-short": (0.09, 0.022, 7000, 0, 1.0),
    "hat-silk": (0.12, 0.030, 6000, 10000, 1.0),
    "hat-thin": (0.07, 0.015, 9000, 0, 1.0),
    "hat-grain": (0.10, 0.025, 7000, 0, 1.35),
    "hat-dark": (0.09, 0.022, 7000, 9500, 1.0),
    "hat-open-modular": (0.35, 0.12, 7000, 0, 1.0),
    "hat-tick": (0.025, 0.004, 10000, 0, 1.9),
    "hat-wash": (0.28, 0.085, 4000, 8000, 0.7),
    "hat-foil": (0.06, 0.012, 8000, 0, 1.22),
    "hat-steel": (0.11, 0.030, 7500, 0, 1.6),
    "hat-dust": (0.08, 0.018, 4500, 7200, 0.82),
    "hat-chip": (0.05, 0.010, 5500, 9000, 2.3),
    "hat-open-dark": (0.40, 0.13, 5000, 8200, 0.85),
}


def _noise(name: str, total: int) -> np.ndarray:
    return dsp.random(name).standard_normal(total)


@cache
def synth_drum(sound: str) -> np.ndarray:
    """A computed drum sound, frames x 2 with a peak of 1. Some names are also names in worker/sounds/."""
    kind = sound.split("-")[0]
    if sound == "kick-slam":
        total = dsp.frames(0.5)
        time = times(total)
        body = np.sin(2 * np.pi * cycles(47 + 160 * np.exp(-time / 0.02))) * np.exp(-time / 0.19)
        click = dsp.filtered_once(
            _noise(sound, total) * np.exp(-time / 0.0015), dsp.high_pass(900), dsp.low_pass(5000), tail=0
        )
        mono = np.tanh(3.2 * body) + 0.2 * click
    elif sound == "snare-slam":
        total = dsp.frames(0.45)
        time = times(total)
        body = np.sin(2 * np.pi * cycles(158 + 110 * np.exp(-time / 0.012))) * np.exp(-time / 0.08)
        rattle = dsp.filtered_once(_noise(sound, total), dsp.high_pass(500), dsp.low_pass(6500), tail=0)
        mono = np.tanh(2.4 * (body + 0.7 * rattle * np.exp(-time / 0.12)))
    elif sound in ("clank", "tick"):
        total = dsp.frames(0.3 if sound == "clank" else 0.05)
        time = times(total)
        partials = (211.0, 347.0, 503.0, 797.0) if sound == "clank" else (1130.0, 1726.0, 2503.0, 3391.0)
        metallic = sum(wave("square", np.full(total, f)) for f in partials)
        band = dsp.band_pass(900, 1.2) if sound == "clank" else dsp.high_pass(2500)
        mono = np.tanh(2 * dsp.filtered_once(metallic, band, tail=0))
        mono = mono * np.exp(-time / (0.07 if sound == "clank" else 0.007))
    elif sound == "rim":  # A stick on the rim: two short high tones and a click.
        total = dsp.frames(0.08)
        time = times(total)
        mono = np.sin(2 * np.pi * 810 * time) * np.exp(-time / 0.016)
        mono += 0.7 * np.sin(2 * np.pi * 1720 * time) * np.exp(-time / 0.008)
        click = dsp.filtered_once(_noise(sound, total) * np.exp(-time / 0.0008), dsp.high_pass(2000), tail=0)
        mono = np.tanh(1.5 * (mono + 0.3 * click))
    elif sound == "rim-soft":  # Lower and duller, without a sharp start.
        total = dsp.frames(0.12)
        time = times(total)
        mono = np.sin(2 * np.pi * 430 * time) * np.exp(-time / 0.026)
        mono += 0.5 * np.sin(2 * np.pi * 915 * time) * np.exp(-time / 0.014)
        click = dsp.filtered_once(_noise(sound, total) * np.exp(-time / 0.002), dsp.low_pass(2500), tail=0)
        mono = dsp.filtered_once(mono + 0.12 * click, dsp.low_pass(2600), tail=0)
        mono *= dsp.ramps(total, 0.003, 0)
    elif sound == "snare-hush":  # A snare under a cloth: no click and no pitch that stands out.
        total = dsp.frames(0.45)
        time = times(total)
        body = np.sin(2 * np.pi * cycles(150 + 35 * np.exp(-time / 0.03))) * np.exp(-time / 0.10)
        rattle = dsp.filtered_once(_noise(sound, total), dsp.high_pass(200), dsp.low_pass(1500), tail=0)
        mono = (body + 0.9 * rattle * np.exp(-time / 0.13)) * dsp.ramps(total, 0.014, 0)
    elif sound == "wood":  # A wood block.
        total = dsp.frames(0.12)
        time = times(total)
        mono = np.sin(2 * np.pi * 1180 * time) * np.exp(-time / 0.022)
        mono += 0.45 * np.sin(2 * np.pi * 2870 * time) * np.exp(-time / 0.009)
    elif kind == "kick":
        bottom, drop, drop_time, decay, drive, clicking = KICKS[sound]
        total = dsp.frames(max(0.45, 3.5 * decay))
        time = times(total)
        body = np.sin(2 * np.pi * cycles(bottom + drop * np.exp(-time / drop_time))) * np.exp(-time / decay)
        click = dsp.filtered_once(_noise(sound, total) * np.exp(-time / 0.002), dsp.high_pass(1500), tail=0)
        mono = np.tanh(drive * body) + clicking * click
    elif kind == "snare":
        tone, drop, body_decay, rattling, low, high, rattle_decay = SNARES[sound]
        total = dsp.frames(0.35)
        time = times(total)
        body = np.sin(2 * np.pi * cycles(tone + drop * np.exp(-time / 0.015))) * np.exp(-time / body_decay)
        rattle = dsp.filtered_once(_noise(sound, total), dsp.high_pass(low), dsp.low_pass(high), tail=0)
        mono = body + rattling * rattle * np.exp(-time / rattle_decay)
    elif sound in CLAPS:
        hands, decay, middle, width = CLAPS[sound]
        total = dsp.frames(max(0.3, 3 * decay))
        time = times(total)
        envelope = 0.55 * np.exp(-time / decay)
        for delay in hands:
            envelope += np.where(time >= delay, np.exp(-np.maximum(time - delay, 0) / 0.004), 0)
        mono = dsp.filtered_once(_noise(sound, total) * envelope, dsp.band_pass(middle, width), tail=0)
    elif kind == "clap":
        total = dsp.frames(0.35)
        time = times(total)
        envelope = 0.6 * np.exp(-time / 0.11)
        for delay in (0.0, 0.011, 0.021):
            envelope += np.where(time >= delay, np.exp(-(time - delay) / 0.004), 0)
        mono = dsp.filtered_once(_noise(sound, total) * envelope, dsp.band_pass(1300, 0.9), tail=0)
    elif kind == "hat":
        # Six squares without a common period, as in analog drum machines.
        seconds, decay, high, low, factor = HATS[sound]
        total = dsp.frames(seconds)
        partials = (205.3, 304.4, 369.6, 522.7, 540.0, 800.0)
        metallic = sum(wave("square", np.full(total, factor * f)) for f in partials)
        metallic = dsp.filtered_once(metallic, dsp.high_pass(high), dsp.high_pass(high), tail=0)
        mono = metallic * np.exp(-times(total) / decay)
        if low:
            mono = dsp.filtered_once(mono, dsp.low_pass(low), tail=0)
    elif kind == "snap":
        total = dsp.frames(0.15)
        burst = _noise(sound, total) * np.exp(-times(total) / 0.018)
        mono = dsp.filtered_once(burst, dsp.band_pass(2300, 2), tail=0)
    else:
        raise ValueError(f"no computed drum is called {sound}")
    mono = mono * dsp.ramps(len(mono), 0.0005, 0.01)
    result = dsp.stereo(mono / np.abs(mono).max())
    result.setflags(write=False)
    return result
