"""The instruments that a song can choose from: leads, keys, second lines, pads, basses and recorded drums.

Each lead is a function of a pitch and the seconds for which it is held. Others know its id only.
An id never changes its sound once a song with it has been approved: a new idea is a new id.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from functools import cache

import numpy as np

from usul_worker.beat.song import Note
from usul_worker.engine import dsp, synth
from usul_worker.engine.dsp import SR
from usul_worker.engine.sounds import sound
from usul_worker.engine.synth import cycles, hz, span, stereo_wave, times, wave
from usul_worker.pitch import tuned

Tone = Callable[[float, float], np.ndarray]

# Drum sounds that are recordings. Some computed sounds have the name of another recording.
RECORDED_DRUMS = frozenset(
    {
        *("kick-heavy", "snare-bright", "snare-live", "snare-crack", "snare-wood", "rim-live", "clap-hands"),
        *("hat-bright", "hat-live", "hat-stick", "hat-pedal"),
        *("hat-open-closing", "hat-open-loose", "hat-open-live", "shaker", "conga", "conga-low"),
    }
)
# The computed clap-2 is older than the use of this recording and keeps its name.
FILES = {"clap-hands": "clap-2"}


@cache
def drum(name: str) -> np.ndarray:
    """Frames x 2 with a peak near 1, computed or recorded."""
    return sound(FILES.get(name, name)) if name in RECORDED_DRUMS else synth.synth_drum(name)


# Building blocks


def _held(seconds: float, release: float) -> tuple[int, np.ndarray]:
    total = dsp.frames(seconds + release)
    return total, times(total)


def _vibrato(time: np.ndarray, rate: float, cents: float, after: float) -> np.ndarray:
    """A factor on the frequency that starts to move some time after the note."""
    depth = cents / 1200 * np.log(2)
    return 1 + depth * np.sin(2 * np.pi * rate * time) * np.clip((time - after) / 0.35, 0, 1)


def _rung(
    pitch: float, partials: Sequence[tuple[float, float, float]], *, attack: float, width: float = 0.35
) -> np.ndarray:
    """Something struck: (ratio, level, seconds until a third is left), a few cents apart on both sides."""
    total = dsp.frames(min(4.5 * max(decay for *_, decay in partials), 3.5))
    time = times(total)
    result = np.zeros((total, 2))
    for cent, pan in ((-3, -width), (3, width)):
        base = hz(pitch + cent / 100)
        tone = np.zeros(total)
        for number, (ratio, strength, decay) in enumerate(partials):
            if base * ratio < 0.4 * SR:
                tone += strength * np.sin(2 * np.pi * base * ratio * time + number) * np.exp(-time / decay)
        result += dsp.stereo(tone, pan)
    return result * dsp.ramps(total, attack, 0.3)[:, None]


def _string(
    pitch: float,
    seconds: float,
    *,
    picked: float,
    slope: float,
    ring: float,
    damping: float,
    noise: float,
    chorus: float = 2.0,
    release: float = 0.12,
) -> np.ndarray:
    """A plucked string: harmonics that miss the place where it is picked, the high ones gone first."""
    total = min(dsp.frames(seconds + release), dsp.frames(3.2))
    time = times(total)
    result = np.zeros((total, 2))
    for cent, pan in ((-chorus, -0.4), (chorus, 0.4)):
        base = hz(pitch + cent / 100)
        tone = np.zeros(total)
        for harmonic in range(1, 25):
            frequency = base * harmonic * np.sqrt(1 + 0.00012 * harmonic**2)
            if frequency > 9000:
                break
            strength = abs(np.sin(np.pi * harmonic * picked)) / harmonic**slope
            fall = np.exp(-time * (1 / ring + damping * harmonic * np.sqrt(base / 220)))
            tone += strength * np.sin(2 * np.pi * frequency * time + 0.7 * harmonic) * fall
        result += dsp.stereo(tone, pan)
    if noise:
        finger = dsp.random("finger").standard_normal(dsp.frames(0.012))
        finger = finger * np.exp(-times(len(finger)) / 0.003)
        finger = dsp.filtered_once(finger, dsp.band_pass(1700, 0.8), tail=0)
        length = min(len(finger), total)
        result[:length] += noise * finger[:length, None]
    return result * dsp.ramps(total, 0.0015, release)[:, None]


def _bright_then_dark(tone: np.ndarray, dark_hz: float, bright_hz: float, opening: np.ndarray) -> np.ndarray:
    """A filter that opens and closes, from two that stand still. Much faster than one that moves."""
    dark = dsp.filtered_once(tone, dsp.low_pass(dark_hz), tail=0)
    bright = dsp.filtered_once(tone, dsp.low_pass(bright_hz, 1.0), tail=0)
    return dark + (bright - dark) * opening[:, None]


def _recorded(zones: Mapping[float, str], *, ring: bool, release: float = 0.25) -> Tone:
    """The closest recording, read a little faster or slower. The keys are the pitches that really sound."""

    def tone(pitch: float, seconds: float) -> np.ndarray:
        root = min(zones, key=lambda each: abs(each - pitch))
        samples = tuned(sound(zones[root]), pitch - root)
        if ring:
            return samples
        samples = samples[: dsp.frames(seconds + release)]
        return samples * dsp.ramps(len(samples), 0, release)[:, None]

    return tone


# Struck and plucked


def _music_box(pitch: float, _: float) -> np.ndarray:
    return _rung(pitch, ((1, 1, 0.75), (2.0, 0.12, 0.5), (3.0, 0.22, 0.22), (6.2, 0.07, 0.05)), attack=0.001)


def _celesta(pitch: float, _: float) -> np.ndarray:
    return _rung(pitch, ((1, 1, 0.55), (2.0, 0.30, 0.35), (4.0, 0.16, 0.12), (8.1, 0.03, 0.03)), attack=0.003)


def _nylon(pitch: float, seconds: float) -> np.ndarray:
    tone = _string(pitch, seconds, picked=0.21, slope=1.25, ring=1.1, damping=0.75, noise=0.25)
    return dsp.filtered_once(tone, dsp.peak(210, 3), dsp.low_pass(4200), tail=0)


def _clean_guitar(pitch: float, seconds: float) -> np.ndarray:
    tone = _string(
        pitch, seconds, picked=0.13, slope=1.0, ring=1.7, damping=0.38, noise=0.15, chorus=6, release=0.2
    )
    return dsp.filtered_once(tone, dsp.peak(900, 2), dsp.low_pass(3600), tail=0)


def _palm_guitar(pitch: float, _: float) -> np.ndarray:
    tone = _string(pitch, 0.4, picked=0.1, slope=1.0, ring=0.16, damping=1.6, noise=0.4, chorus=5)
    return dsp.filtered_once(np.tanh(1.4 * tone), dsp.low_pass(2600), tail=0)


def _pizzicato(pitch: float, _: float) -> np.ndarray:
    tone = _string(pitch, 0.5, picked=0.3, slope=1.4, ring=0.22, damping=1.7, noise=0.3, chorus=7)
    return dsp.filtered_once(tone, dsp.peak(320, 3), dsp.low_pass(2400), tail=0)


def _synth_pluck(pitch: float, seconds: float) -> np.ndarray:
    total, time = _held(min(seconds, 0.5), 0.35)
    tone = stereo_wave("saw", hz(pitch), total, (-9, 0, 10), 0.6)
    tone = _bright_then_dark(tone, 380, 4200, np.exp(-time / 0.07))
    return tone * (np.exp(-time / 0.35) * dsp.ramps(total, 0.002, 0.3))[:, None]


def _cowbell(pitch: float, _: float) -> np.ndarray:
    """Two squares a fifth apart behind a band, as in analog drum machines, but in tune."""
    total = dsp.frames(0.55)
    time = times(total)
    base = hz(pitch)
    tone = wave("square", np.full(total, base)) + 0.8 * wave("square", np.full(total, 1.4983 * base), 0.3)
    tone = dsp.filtered_once(tone, dsp.high_pass(0.9 * base), dsp.low_pass(3800), tail=0)
    envelope = 0.65 * np.exp(-time / 0.022) + 0.35 * np.exp(-time / 0.16)
    return dsp.stereo(np.tanh(1.6 * tone * envelope) * dsp.ramps(total, 0.001, 0.1))


def _cowbell_low(pitch: float, _: float) -> np.ndarray:
    """A larger bell: longer, darker, with its own octave below."""
    total = dsp.frames(0.9)
    time = times(total)
    base = hz(pitch)
    tone = wave("square", np.full(total, base)) + 0.6 * wave("square", np.full(total, 1.4983 * base), 0.3)
    tone += 0.5 * np.sin(np.pi * base * time)
    tone = dsp.filtered_once(tone, dsp.high_pass(0.45 * base), dsp.low_pass(2200), tail=0)
    envelope = 0.55 * np.exp(-time / 0.03) + 0.45 * np.exp(-time / 0.26)
    return dsp.stereo(np.tanh(1.8 * tone * envelope) * dsp.ramps(total, 0.001, 0.15))


def _cowbell_hot(pitch: float, _: float) -> np.ndarray:
    """The bell through an overdriven input: dense and close."""
    total = dsp.frames(0.6)
    time = times(total)
    base = hz(pitch)
    tone = wave("square", np.full(total, base)) + 0.7 * wave("square", np.full(total, 1.4983 * base), 0.3)
    tone = dsp.filtered_once(tone, dsp.high_pass(0.8 * base), dsp.low_pass(5200), tail=0)
    envelope = 0.5 * np.exp(-time / 0.03) + 0.5 * np.exp(-time / 0.18)
    driven = np.tanh(5 * tone * envelope)
    driven = dsp.filtered_once(driven, dsp.low_pass(4200), tail=0)
    return dsp.stereo(driven * dsp.ramps(total, 0.001, 0.12))


# Blown, bowed, sung and held


def _flute(pitch: float, seconds: float) -> np.ndarray:
    total, time = _held(seconds, 0.14)
    phase = 2 * np.pi * cycles(hz(pitch) * _vibrato(time, 5.1, 16, 0.22))
    tone = np.sin(phase) + 0.30 * np.sin(2 * phase) + 0.10 * np.sin(3 * phase) + 0.03 * np.sin(4 * phase)
    breath = dsp.random(f"breath {pitch}").standard_normal(total)
    breath = dsp.filtered_once(breath, dsp.band_pass(min(2.5 * hz(pitch), 5000), 1.2), tail=0)
    tone += breath * (0.05 + 0.20 * np.exp(-time / 0.04))
    return dsp.stereo(tone * dsp.ramps(total, 0.055, 0.14))


def _reed(pitch: float, seconds: float) -> np.ndarray:
    total, time = _held(seconds, 0.10)
    phase = 2 * np.pi * cycles(hz(pitch) * _vibrato(time, 4.6, 9, 0.35))
    levels = {1: 1.0, 2: 0.06, 3: 0.42, 4: 0.05, 5: 0.20, 7: 0.10, 9: 0.05}
    tone = sum(strength * np.sin(number * phase) for number, strength in levels.items())
    tone = dsp.filtered_once(tone, dsp.low_pass(3000), tail=0)
    return dsp.stereo(tone * dsp.ramps(total, 0.035, 0.10))


def _muted_horn(pitch: float, seconds: float) -> np.ndarray:
    """A brass sound behind a mute: a narrow band in the middle, brighter at the start."""
    total, time = _held(seconds, 0.10)
    tone = wave("saw", hz(pitch) * _vibrato(time, 5.4, 14, 0.25) * (1 - 0.012 * np.exp(-time / 0.025)))
    tone = dsp.filtered_once(tone, dsp.band_pass(1250, 0.9), tail=0) + 0.35 * dsp.filtered_once(
        tone, dsp.low_pass(500), tail=0
    )
    tone = _bright_then_dark(dsp.stereo(tone), 1300, 3800, 0.35 + 0.65 * np.exp(-time / 0.12))
    return tone * dsp.ramps(total, 0.025, 0.10)[:, None]


def _violin(pitch: float, seconds: float) -> np.ndarray:
    total, time = _held(seconds, 0.22)
    result = np.zeros((total, 2))
    for cent, pan, rate in ((-6, -0.5, 5.3), (0, 0.0, 5.7), (7, 0.5, 6.0)):
        frequency = hz(pitch + cent / 100) * _vibrato(time, rate, 13, 0.18)
        result += dsp.stereo(wave("saw", frequency, 0.37 * rate), pan)
    result = dsp.filtered_once(result, dsp.peak(520, 3), dsp.peak(1500, 2), dsp.low_pass(3300), tail=0)
    return result * dsp.ramps(total, min(0.09, seconds / 2), 0.22)[:, None]


def _vox(pitch: float, seconds: float) -> np.ndarray:
    """A sung "oo", computed: saws behind the resonances of a vowel. No recorded voice."""
    total, time = _held(seconds, 0.25)
    result = np.zeros((total, 2))
    for cent, pan, rate in ((-8, -0.6, 4.7), (1, 0.1, 5.2), (9, 0.5, 5.6)):
        frequency = hz(pitch + cent / 100) * _vibrato(time, rate, 18, 0.2)
        result += dsp.stereo(wave("saw", frequency, 0.21 * rate), pan)
    vowel = (
        dsp.filtered_once(result, dsp.band_pass(430, 3), tail=0)
        + 0.5 * dsp.filtered_once(result, dsp.band_pass(860, 4), tail=0)
        + 0.10 * dsp.filtered_once(result, dsp.band_pass(2500, 4), tail=0)
        + 0.30 * dsp.filtered_once(result, dsp.low_pass(500), tail=0)
    )
    return vowel * dsp.ramps(total, min(0.11, seconds / 2), 0.25)[:, None]


def _sine_lead(pitch: float, seconds: float) -> np.ndarray:
    total, time = _held(seconds, 0.12)
    scoop = 1 - 0.028 * np.exp(-time / 0.03)  # It starts half a step below its note.
    phase = 2 * np.pi * cycles(hz(pitch) * scoop * _vibrato(time, 5.5, 22, 0.15))
    tone = np.sin(phase + 0.35 * np.sin(phase)) + 0.08 * np.sin(3 * phase)
    return dsp.stereo(tone * dsp.ramps(total, 0.02, 0.12))


def _square_lead(pitch: float, seconds: float) -> np.ndarray:
    total, time = _held(seconds, 0.09)
    result = np.zeros((total, 2))
    for cent, pan in ((-5, -0.4), (6, 0.4)):
        result += dsp.stereo(wave("square", hz(pitch + cent / 100) * _vibrato(time, 5.0, 12, 0.25), 0.1), pan)
    result = _bright_then_dark(result, 900, 3000, np.exp(-time / 0.18))
    return result * dsp.ramps(total, 0.006, 0.09)[:, None]


def _saw_lead(pitch: float, seconds: float) -> np.ndarray:
    total, time = _held(seconds, 0.22)
    result = stereo_wave("saw", hz(pitch), total, (-17, -8, 0, 7, 16), 0.8)
    result = _bright_then_dark(result, 850, 4800, 0.25 + 0.75 * np.exp(-time / 0.3))
    return result * dsp.ramps(total, 0.012, 0.22)[:, None]


# Ratio to the note and level, as the drawbars of an organ.
DRAWBARS = ((0.5, 0.55), (1.0, 1.0), (1.5, 0.30), (2.0, 0.55), (3.0, 0.22), (4.0, 0.12))


def _organ(pitch: float, seconds: float) -> np.ndarray:
    """The two sides turn against each other, as a rotating speaker does."""
    total, time = _held(seconds, 0.07)
    result = np.zeros((total, 2))
    for side, start in ((0, 0.0), (1, np.pi)):
        turn = 1 + 0.0022 * np.sin(2 * np.pi * 5.8 * time + start)
        phase = 2 * np.pi * cycles(hz(pitch) * turn)
        tone = sum(strength * np.sin(ratio * phase) for ratio, strength in DRAWBARS)
        result[:, side] = np.tanh(0.7 * tone) * (0.88 + 0.12 * np.sin(2 * np.pi * 5.8 * time + start))
    return result * dsp.ramps(total, 0.006, 0.07)[:, None]


def _bowed_glass(pitch: float, seconds: float) -> np.ndarray:
    total, time = _held(seconds, 0.5)
    result = np.zeros((total, 2))
    for cent, pan, beat in ((-5, -0.5, 0.7), (6, 0.5, 0.9)):
        base = hz(pitch + cent / 100)
        for ratio, strength in ((1, 1.0), (2.0, 0.28), (3.01, 0.10)):
            swell = 1 - 0.3 * np.sin(2 * np.pi * beat * ratio * time) ** 2
            result += dsp.stereo(strength * swell * np.sin(2 * np.pi * base * ratio * time), pan)
    return result * dsp.ramps(total, min(0.35, 0.6 * seconds), 0.5)[:, None]


@dataclass(frozen=True)
class Echo:
    beats: float
    send: float = 0.2
    feedback: float = 0.35
    hz: float = 2800


EIGHTH, QUARTER = Echo(0.5), Echo(1.0, 0.18, 0.4)


@dataclass(frozen=True)
class Instrument:
    tone: Tone
    middle: int  # The MIDI note around which it sounds as intended.
    hall: float = 0.3  # How much of the hall is added.
    echo: Echo | None = None
    lowest_hz: float = 160  # What is below belongs to the bass.
    # How long it can sound: a melody for a held instrument needs other notes than one for a struck one.
    held: bool = False


INSTRUMENTS: Mapping[str, Instrument] = {
    # Recorded, CC0. The pitches are measured: the kalimba is not tuned as a piano is.
    "kalimba": Instrument(
        _recorded(
            {
                61.20: "kalimba-C#4",
                66.17: "kalimba-F#4",
                71.18: "kalimba-B4",
                75.27: "kalimba-D#5",
                78.36: "kalimba-F#5",
            },
            ring=True,
        ),
        70,
        0.3,
        EIGHTH,
    ),
    "vibes": Instrument(
        _recorded({60: "vibes-C4", 67: "vibes-G4", 74: "vibes-D5", 81: "vibes-A5"}, ring=True), 70, 0.28
    ),
    "harp": Instrument(
        _recorded(
            {54.91: "harp-G3", 61.87: "harp-D4", 68.89: "harp-A4", 75.88: "harp-E5"}, ring=False, release=0.8
        ),
        67,
        0.35,
        QUARTER,
    ),
    "marimba": Instrument(
        _recorded({59: "marimba-B3", 65: "marimba-F4", 72: "marimba-C5", 79: "marimba-G5"}, ring=True),
        68,
        0.25,
        EIGHTH,
    ),
    "lute": Instrument(
        _recorded({58: "lute-A#3", 64: "lute-E4", 70: "lute-A#4", 76: "lute-E5"}, ring=False), 66, 0.3, EIGHTH
    ),
    "e-piano": Instrument(
        _recorded(
            {44: "e-piano-G#2", 52: "e-piano-E3", 60: "e-piano-C4", 68: "e-piano-G#4", 76: "e-piano-E5"},
            ring=False,
        ),
        64,
        0.18,
    ),
    "felt-piano": Instrument(
        _recorded(
            {
                42.9: "felt-G2",
                49: "felt-C#3",
                55: "felt-G3",
                61: "felt-C#4",
                67: "felt-G4",
                73: "felt-C#5",
            },
            ring=False,
            release=0.35,
        ),
        62,
        0.3,
    ),
    # Computed.
    "music-box": Instrument(_music_box, 74, 0.35, QUARTER),
    "celesta": Instrument(_celesta, 72, 0.35),
    "nylon": Instrument(_nylon, 62, 0.25),
    "clean-guitar": Instrument(_clean_guitar, 62, 0.35, EIGHTH),
    "palm-guitar": Instrument(_palm_guitar, 58, 0.2, EIGHTH),
    "pizzicato": Instrument(_pizzicato, 64, 0.35),
    "synth-pluck": Instrument(_synth_pluck, 67, 0.3, EIGHTH),
    "cowbell": Instrument(_cowbell, 70, 0.14),
    "cowbell-low": Instrument(_cowbell_low, 58, 0.2),
    "cowbell-hot": Instrument(_cowbell_hot, 69, 0.1, EIGHTH),
    "flute": Instrument(_flute, 72, 0.35, held=True),
    "reed": Instrument(_reed, 64, 0.3, held=True),
    "muted-horn": Instrument(_muted_horn, 65, 0.25, held=True),
    "violin": Instrument(_violin, 69, 0.4, held=True),
    "vox": Instrument(_vox, 67, 0.45, held=True),
    "sine-lead": Instrument(_sine_lead, 72, 0.25, EIGHTH, held=True),
    "square-lead": Instrument(_square_lead, 67, 0.22, held=True),
    "saw-lead": Instrument(_saw_lead, 67, 0.3, EIGHTH, held=True),
    "organ": Instrument(_organ, 62, 0.2, held=True),
    "bowed-glass": Instrument(_bowed_glass, 72, 0.5, held=True),
}


def line(name: str, notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    """All notes of an instrument, dry. Equal notes are made once."""
    of = INSTRUMENTS[name]
    result = np.zeros((length, 2))
    made: dict[tuple[int, int], np.ndarray] = {}
    for note in notes:
        key = (note.pitch, note.length)
        if key not in made:
            made[key] = of.tone(note.pitch, note.length * per_tick)
        dsp.add(result, span(note, per_tick)[0], made[key] * synth.level(note))
    return dsp.filtered(result, dsp.high_pass(of.lowest_hz))


# Pads


@dataclass(frozen=True)
class Pad:
    shape: str
    cents: tuple[float, ...]
    attack: float
    release: float
    low_pass: tuple[float, float]  # It opens and closes between these once.
    octave: float = 0.0  # Level of the same voices an octave higher.
    below: float = 0.0  # And of a sine an octave lower.
    wow: float = 0.0  # Cents by which the pitch drifts, as on a worn tape.
    tremble: float = 0.0  # Depth of a fast change of the level.
    low_hz: float = 200
    hall: float = 0.45


PADS: Mapping[str, Pad] = {
    "pad-glass": Pad("triangle", (-6, 5), 0.6, 1.6, (2200, 5200), octave=0.45, hall=0.6),
    "pad-strings": Pad("saw", (-15, -8, -2, 4, 10, 16), 0.35, 0.9, (1500, 2600), hall=0.5),
    "pad-tape": Pad("saw", (-10, 0, 9), 0.5, 1.2, (700, 1300), wow=14, hall=0.35),
    "pad-hollow": Pad("square", (-7, 6), 0.4, 1.0, (600, 1500), hall=0.45),
    "pad-air": Pad("saw", (-12, -4, 5, 13), 0.9, 1.8, (2500, 5000), octave=0.6, low_hz=650, hall=0.7),
    "pad-dark": Pad("saw", (-11, -3, 4, 12), 0.7, 1.4, (260, 620), below=0.3, low_hz=130, hall=0.45),
    "pad-tremolo": Pad("saw", (-13, -5, 3, 12), 0.15, 0.5, (1000, 2200), tremble=0.55, hall=0.4),
}


def pad(name: str, notes: Sequence[Note], length: int, per_tick: float) -> np.ndarray:
    of = PADS[name]
    rng = dsp.random(name)
    pans = np.linspace(-0.8, 0.8, len(of.cents))
    result = np.zeros((length, 2))
    for note in notes:
        start, held = span(note, per_tick)
        total = held + dsp.frames(of.release)
        time = times(total)
        envelope = dsp.ramps(total, min(of.attack, held / SR), of.release)
        envelope *= synth.level(note) / np.sqrt(len(of.cents))
        drift = 1.0
        if of.wow:
            depth = of.wow / 1200 * np.log(2)
            drift = 1 + depth * (np.sin(2 * np.pi * 0.55 * time) + 0.4 * np.sin(2 * np.pi * 1.7 * time)) / 1.4
        if of.tremble:
            envelope *= 1 - of.tremble * (0.5 + 0.5 * np.sin(2 * np.pi * 6.4 * time))
        for cent, pan in zip(of.cents, rng.permutation(pans), strict=True):
            frequency = np.full(total, hz(note.pitch + cent / 100)) * drift
            voice = wave(of.shape, frequency, rng.random())
            if of.octave:
                voice += of.octave * wave(of.shape, 2 * frequency, rng.random())
            dsp.add(result, start, dsp.stereo(voice * envelope, float(pan)))
        if of.below:
            deep = np.sin(2 * np.pi * hz(note.pitch - 12) * time)
            dsp.add(result, start, dsp.stereo(of.below * deep * envelope))
    low, high = of.low_pass
    return dsp.swept(result, synth.lfo(length, 1, low, high, -0.25), lambda f: dsp.low_pass(f, 0.9))


# Basses that are not an 808


def _finger_bass(pitch: np.ndarray, level: float) -> np.ndarray:
    """A bass guitar, played with the fingers."""
    total, base = len(pitch), hz(pitch)
    time, phase = times(total), 2 * np.pi * cycles(base)
    tone = sum(
        abs(np.sin(np.pi * harmonic * 0.22))
        / harmonic**0.95
        * np.sin(harmonic * phase)
        * np.exp(-time * (0.8 + 1.1 * harmonic))
        for harmonic in range(1, 13)
    )
    return tone * dsp.ramps(total, 0.004, synth.BASS_RELEASE) * level**0.5


def _upright_bass(pitch: np.ndarray, level: float) -> np.ndarray:
    """A double bass, plucked: round, with the knock of the string on the wood."""
    total, base = len(pitch), hz(pitch)
    time = times(total)
    phase = 2 * np.pi * cycles(base * (1 + 0.010 * np.exp(-time / 0.03)))
    tone = np.sin(phase) * np.exp(-time / 0.75)
    for harmonic, strength in ((2, 0.55), (3, 0.30), (4, 0.16), (5, 0.08)):
        tone += strength * np.sin(harmonic * phase + harmonic) * np.exp(-time * (1.5 + 1.8 * harmonic))
    tone += 0.35 * np.sin(2 * np.pi * 145 * time) * np.exp(-time / 0.02)
    return tone * dsp.ramps(total, 0.007, synth.BASS_RELEASE) * level**0.5


def _reese(pitch: np.ndarray, level: float) -> np.ndarray:
    """Two saws that beat against each other over a clean low tone."""
    total, base = len(pitch), hz(pitch)
    saws = wave("saw", base * 2 ** (-11 / 1200)) + wave("saw", base * 2 ** (12 / 1200), 0.4)
    tone = 0.35 * saws + 0.8 * np.sin(2 * np.pi * cycles(base))
    return tone * dsp.ramps(total, 0.012, synth.BASS_RELEASE) * level**0.5


def _synth_bass(pitch: np.ndarray, level: float) -> np.ndarray:
    total, base = len(pitch), hz(pitch)
    time = times(total)
    tone = 0.6 * wave("square", base) + 0.4 * wave("saw", base, 0.25)
    dark = dsp.filtered_once(tone, dsp.low_pass(240), tail=0)
    bright = dsp.filtered_once(tone, dsp.low_pass(1300, 1.4), tail=0)
    tone = dark + (bright - dark) * np.exp(-time / 0.13) + 0.5 * np.sin(2 * np.pi * cycles(base))
    return tone * (0.6 + 0.4 * np.exp(-time / 0.4)) * dsp.ramps(total, 0.005, 0.02) * level**0.5


BASSES: Mapping[str, Callable[[np.ndarray, float], np.ndarray]] = {
    "finger": _finger_bass,
    "upright": _upright_bass,
    "reese": _reese,
    "synth": _synth_bass,
}


def bass(
    voice: str,
    notes: Sequence[Note],
    length: int,
    per_tick: float,
    *,
    drive: float,
    top_hz: float,
    glide_seconds: float = 0.09,
) -> np.ndarray:
    result = np.zeros(length)
    for phrase in synth.phrases_of(notes, length, per_tick, glide_seconds):
        dsp.add(result, phrase.start, BASSES[voice](phrase.pitch, phrase.level))
    result = dsp.saturated(result / 1.5, lambda x: np.tanh(drive * x))
    return dsp.filtered(result, dsp.high_pass(30), dsp.low_pass(top_hz))
