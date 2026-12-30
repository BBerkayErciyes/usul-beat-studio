"""The finished mix, an option: room between the instruments, width, tone and glue.

Everything here is decided by the hook of a song and is then the same for all of it, so a loop and the
hook of its song sound alike.
"""

from dataclasses import dataclass

import numpy as np

from usul_worker.engine import dsp
from usul_worker.engine.dsp import SR, Biquad

CORRECTIONS = 3  # Of the level. One, as for the plain mix, ends too low when the limiter works a lot.
# The music leaves the low end to kick and 808, and is a little wider and less muddy.
MUSIC_LOW_HZ = 110
MUD = dsp.peak(300, -1.5, 0.9)
MUSIC_WIDTH_DB, TOPS_WIDTH_DB = 3.0, 3.0
TOPS = ("hats", "percussion")

# The energy of an octave against the whole, in dB, that a mix is moved towards. Above 100 Hz it falls by
# about 2 dB in each octave: a rule of thumb for released music, not a measurement of rap.
OCTAVES = (37.5, 75, 150, 300, 600, 1200, 2400, 4800, 9600)
TARGET_DB = (-7.5, -3.5, -7.0, -9.5, -11.5, -13.5, -16.0, -18.5, -21.5)
SHARE = 0.6  # Of the distance. The rest is the character of the song.
MOST_DB = ((-3.0, 0.0), (-2.0, 1.5), (-2.5, 1.5), *[(-3.0, 4.0)] * 6)  # Cut and lift of each octave.

GLUE_DB, GLUE_SPEED, GLUE_SECONDS = 2.0, 30, 0.02


def _wider(audio: np.ndarray, side_db: float, above: Biquad | None = None) -> np.ndarray:
    """Only the difference of the sides grows, so nothing changes for a listener in mono."""
    side = (audio[:, 0] - audio[:, 1]) / 2
    if above:
        side = dsp.filtered(side, above)
    more = side * (dsp.db(side_db) - 1)
    return audio + np.stack([more, -more], axis=1)


def tops(audio: np.ndarray) -> np.ndarray:
    return _wider(audio, TOPS_WIDTH_DB)


def music(audio: np.ndarray) -> np.ndarray:
    room = dsp.filtered(audio, dsp.high_pass(MUSIC_LOW_HZ), MUD)
    return _wider(room, MUSIC_WIDTH_DB, dsp.high_pass(250))


def octaves_of(loop: np.ndarray) -> np.ndarray:
    """The energy around each of OCTAVES against the whole, in dB."""
    power = (np.abs(np.fft.rfft(dsp.extended(loop, 0, 0)[0], axis=0)) ** 2).sum(axis=1)
    hz = np.fft.rfftfreq(2 * len(power) - 2, 1 / SR)
    edges = np.searchsorted(hz, [centre * 2**0.5 / 2 for centre in OCTAVES] + [OCTAVES[-1] * 2**0.5])
    bands = np.add.reduceat(power, edges)[:-1]
    return 10 * np.log10(np.maximum(bands, 1e-12) / max(power.sum(), 1e-12))


def _tone(hook: np.ndarray) -> tuple[Biquad, ...]:
    cut, lift = np.array(MOST_DB).T
    wanted = np.clip(SHARE * (np.array(TARGET_DB) - octaves_of(hook)), cut, lift)
    # Neighbouring filters overlap: the gains that together give what is wanted at each octave.
    turn = np.exp(-2j * np.pi * np.array(OCTAVES) / SR)
    overlap = np.empty((len(OCTAVES), len(OCTAVES)))
    for column, centre in enumerate(OCTAVES):
        (b0, b1, b2), (a0, a1, a2) = dsp.peak(centre, 1.0)
        overlap[:, column] = 20 * np.log10(
            np.abs((b0 + turn * (b1 + turn * b2)) / (a0 + turn * (a1 + turn * a2)))
        )
    gains = np.linalg.solve(overlap, wanted)
    return tuple(dsp.peak(centre, gain) for centre, gain in zip(OCTAVES, gains, strict=True))


def _level(audio: np.ndarray) -> np.ndarray:
    """How loud each frame is, in dB. The bass counts little, so that an 808 does not pull the rest down."""
    heard = dsp.filtered(audio, dsp.high_pass(120))
    power = dsp.moving_average((heard**2).sum(axis=1), dsp.frames(GLUE_SECONDS))
    return 10 * np.log10(np.maximum(power, 1e-9))


@dataclass(frozen=True)
class Finish:
    tone: tuple[Biquad, ...]
    threshold: float  # dB, from here the glue holds back one half of what is above.

    @classmethod
    def of(cls, hook: np.ndarray) -> "Finish":
        tone = _tone(hook)
        level = _level(dsp.filtered(hook, *tone))
        return cls(tone, float(np.percentile(level, 95)) - 2 * GLUE_DB)

    def __call__(self, premix: np.ndarray) -> np.ndarray:
        bus = dsp.filtered(premix, *self.tone)
        held = dsp.released(np.maximum(0, _level(bus) - self.threshold) / 2, GLUE_SPEED)
        return bus * dsp.db(-dsp.moving_average(held, dsp.frames(GLUE_SECONDS)))[:, None]
