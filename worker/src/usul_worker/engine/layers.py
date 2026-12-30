"""The layers of a loop: what plays on a track, with its effects. A `Part` is a layer and its loudness.

A layer is a function of the `Studio`, which holds the loop and the two rooms. It returns frames x 2.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

import numpy as np

from usul_worker.beat.song import BAR, Loop, Note
from usul_worker.engine import dsp, instruments, mix, synth
from usul_worker.engine.dsp import SR
from usul_worker.engine.sounds import sound
from usul_worker.pitch import tuned

# How the 808 makes room for each kick.
BASS_DUCK = {"depth_db": 9.0, "hold": 0.035, "release": 0.13}
# Gain of a lane against the others of its stem, in dB.
LANE_DB = {"clap": -5.0, "open_hat": -3.0}
PIANO = {60: "piano-C4", 64: "piano-E4", 68: "piano-G#4", 72: "piano-C5", 76: "piano-E5"}


@dataclass(frozen=True)
class Part:
    lufs: float  # Loudness of the stem before the master. It sets the balance.
    play: "Layer"


class Studio:
    def __init__(
        self, loop: Loop, hall_seconds: float, rooms: tuple[np.ndarray, np.ndarray] | None = None
    ) -> None:
        self.loop = loop
        self.per_tick = loop.seconds_per_tick
        self.length = round(loop.total_ticks * self.per_tick * SR)
        self.beat = 60 / loop.bpm
        self.hall, self.room = rooms or (
            dsp.impulse(hall_seconds, predelay=0.03, name="hall"),
            dsp.impulse(0.7, predelay=0.008, name="room"),
        )

    def notes(self, track: str) -> tuple[Note, ...]:
        return self.loop.tracks.get(track, ())

    def starts(self, track: str) -> list[int]:
        return [synth.span(note, self.per_tick)[0] for note in self.notes(track)]

    def frame(self, tick: int) -> int:
        return round(tick * self.per_tick * SR)

    def stem(self, part: Part) -> np.ndarray:
        return mix.at_loudness(part.play(self), part.lufs)

    def reverberated(self, dry: np.ndarray, room: np.ndarray, send: float) -> np.ndarray:
        wet = dsp.reverb(dry, room, dsp.high_pass(280), dsp.low_pass(7500))
        return dry + send * wet

    def ducked(
        self, stem: np.ndarray, track: str, depth_db: float, release: float, hold: float = 0.035
    ) -> np.ndarray:
        gain = dsp.duck(self.length, self.starts(track), depth_db=depth_db, hold=hold, release=release)
        return stem * gain[:, None]

    def echoed(self, dry: np.ndarray, beats: float, *, send: float, feedback: float, hz: float) -> np.ndarray:
        return dry + send * dsp.echo(dry, beats * self.beat, feedback=feedback, hz=hz)

    def silenced(self, stem: np.ndarray, ticks: Sequence[tuple[int, int]]) -> np.ndarray:
        """Cuts holes: (start, length) in ticks."""
        gain = np.ones(self.length)
        for tick, length in ticks:
            start, total = self.frame(tick), self.frame(length)
            dsp.add(gain, start, -dsp.ramps(total, 0.004, 0.004))
        return stem * np.clip(gain, 0, 1)[:, None]


Layer = Callable[[Studio], np.ndarray]


def hits(studio: Studio, track: str, kit: Mapping[str, str]) -> np.ndarray:
    """The drums of a track. `kit` names the sound of each lane."""
    result = np.zeros((studio.length, 2))
    read: dict[tuple[str, float], np.ndarray] = {}
    for note in studio.notes(track):
        sound_of = (kit.get(note.lane, note.lane), note.tune)
        if sound_of not in read:
            read[sound_of] = tuned(instruments.drum(sound_of[0]), note.tune)
        samples = read[sound_of]
        gain = synth.level(note) * dsp.db(LANE_DB.get(note.lane, 0))
        dsp.add(result, synth.span(note, studio.per_tick)[0], samples * gain)
    return result


# Drums


def kick(kit: Mapping[str, str]) -> Layer:
    return lambda studio: dsp.filtered(hits(studio, "kick", kit), dsp.high_pass(30), dsp.peak(95, 2.5))


def snare(kit: Mapping[str, str], *, send: float = 0.18, hall: bool = False) -> Layer:
    def play(studio: Studio) -> np.ndarray:
        dry = dsp.filtered(hits(studio, "snare", kit), dsp.high_pass(110))
        return studio.reverberated(dry, studio.hall if hall else studio.room, send)

    return play


def hats(kit: Mapping[str, str]) -> Layer:
    def play(studio: Studio) -> np.ndarray:
        dry = dsp.filtered(hits(studio, "hats", kit), dsp.high_pass(450))
        return studio.reverberated(studio.ducked(dry, "snare", 3, 0.08), studio.room, 0.06)

    return play


def percussion(kit: Mapping[str, str], *, send: float = 0.25) -> Layer:
    def play(studio: Studio) -> np.ndarray:
        dry = dsp.filtered(hits(studio, "percussion", kit), dsp.high_pass(250))
        return studio.reverberated(dry, studio.room, send)

    return play


# 808


def bass(drive: float, top_hz: float, voice: str = "808", **shape: float) -> Layer:
    """`shape`: decay, sustain, drop and glide_seconds of `synth.bass`. Other voices have only the last."""

    def play(studio: Studio) -> np.ndarray:
        of = (studio.notes("808"), studio.length, studio.per_tick)
        if voice == "808":
            played = synth.bass(*of, drive=drive, top_hz=top_hz, **shape)
        else:
            played = instruments.bass(voice, *of, drive=drive, top_hz=top_hz, **shape)
        return studio.ducked(dsp.stereo(played), "kick", **BASS_DUCK)

    return play


# Pads and beds


def _bed(studio: Studio, dry: np.ndarray, low_hz: float, send: float) -> np.ndarray:
    wet = studio.reverberated(dsp.filtered(dry, dsp.high_pass(low_hz)), studio.hall, send)
    return studio.ducked(wet, "kick", 3, 0.2)


def warm_pad(studio: Studio) -> np.ndarray:
    return _bed(studio, synth.pad_warm(studio.notes("pad"), studio.length, studio.per_tick), 200, 0.45)


def choir_pad(studio: Studio) -> np.ndarray:
    """The dark choir of the sound test as a pad."""
    return _bed(studio, synth.choir(studio.notes("pad"), studio.length, studio.per_tick), 200, 0.6)


def pad(name: str) -> Layer:
    of = instruments.PADS[name]

    def play(studio: Studio) -> np.ndarray:
        dry = instruments.pad(name, studio.notes("pad"), studio.length, studio.per_tick)
        return _bed(studio, dry, of.low_hz, of.hall)

    return play


def drone(studio: Studio) -> np.ndarray:
    return _bed(studio, synth.drone(studio.notes("atmosphere"), studio.length, studio.per_tick), 120, 0.5)


def vinyl(studio: Studio) -> np.ndarray:
    return synth.vinyl(studio.length)


def haze(studio: Studio) -> np.ndarray:
    return _bed(studio, synth.haze(studio.notes("haze"), studio.length, studio.per_tick), 250, 0.8)


# Melodies


def _piano(studio: Studio, track: str) -> np.ndarray:
    zones = {pitch: sound(name) for pitch, name in PIANO.items()}
    return synth.sampled(studio.notes(track), studio.length, studio.per_tick, zones)


def _sung(studio: Studio, dry: np.ndarray) -> np.ndarray:
    """The space of a lead melody: dotted eighth repeats and the hall."""
    dry = dsp.filtered(dry, dsp.high_pass(220))
    return studio.reverberated(studio.echoed(dry, 0.75, send=0.22, feedback=0.45, hz=2800), studio.hall, 0.35)


def piano_melody(studio: Studio) -> np.ndarray:
    return _sung(studio, _piano(studio, "melody"))


def bell_melody(studio: Studio) -> np.ndarray:
    return _sung(studio, synth.bell(studio.notes("melody"), studio.length, studio.per_tick))


def glass_counter(studio: Studio) -> np.ndarray:
    dry = synth.glass(studio.notes("counter"), studio.length, studio.per_tick)
    dry = dsp.filtered(dry, dsp.high_pass(320))
    return studio.reverberated(studio.echoed(dry, 0.5, send=0.2, feedback=0.35, hz=3500), studio.hall, 0.45)


def played(track: str, name: str) -> Layer:
    """Any of the instruments, with the space that it has been given."""
    of = instruments.INSTRUMENTS[name]

    def play(studio: Studio) -> np.ndarray:
        sung = instruments.line(name, studio.notes(track), studio.length, studio.per_tick)
        if of.echo is not None:
            echo = of.echo
            sung = studio.echoed(sung, echo.beats, send=echo.send, feedback=echo.feedback, hz=echo.hz)
        return studio.reverberated(sung, studio.hall, of.hall)

    return play


def low_octave(studio: Studio) -> np.ndarray:
    """The melody again, an octave down, on the piano."""
    dry = dsp.filtered(_piano(studio, "octave"), dsp.high_pass(110), dsp.low_pass(1800))
    return studio.reverberated(dry, studio.hall, 0.3)


def soft_pluck(studio: Studio) -> np.ndarray:
    dry = dsp.filtered(synth.pluck(studio.notes("pluck"), studio.length, studio.per_tick), dsp.high_pass(250))
    return studio.reverberated(studio.echoed(dry, 0.75, send=0.18, feedback=0.35, hz=2200), studio.hall, 0.3)


# The motifs of the hard directions


def brass_motif(studio: Studio) -> np.ndarray:
    dry = synth.brass(studio.notes("brass"), studio.length, studio.per_tick)
    return studio.ducked(
        studio.reverberated(dsp.filtered(dry, dsp.high_pass(90)), studio.hall, 0.3), "kick", 4, 0.15
    )


def string_motif(studio: Studio) -> np.ndarray:
    dry = synth.strings(studio.notes("strings"), studio.length, studio.per_tick)
    wet = studio.reverberated(dsp.filtered(dry, dsp.high_pass(100)), studio.hall, 0.35)
    return studio.ducked(wet, "kick", 4, 0.15)


def dark_piano(studio: Studio) -> np.ndarray:
    """Low piano notes, each announced by its own reverberation played backwards."""
    dry = dsp.filtered(_piano(studio, "piano"), dsp.high_pass(90), dsp.low_pass(2400))
    swell = dsp.reverb(np.roll(dry, -studio.frame(BAR // 4), axis=0)[::-1], studio.hall)[::-1]
    return studio.reverberated(dry, studio.hall, 0.6) + 0.5 * dsp.filtered(swell, dsp.high_pass(200))


# Textures. None of them is made of noise or of short high tones.


def metal_groan(studio: Studio) -> np.ndarray:
    dry = synth.groan(studio.notes("groan"), studio.length, studio.per_tick)
    return studio.reverberated(dsp.filtered(dry, dsp.high_pass(130)), studio.hall, 0.8)


def low_growl(studio: Studio) -> np.ndarray:
    dry = synth.growl(studio.notes("growl"), studio.length, studio.per_tick)
    return studio.reverberated(dsp.filtered(dry, dsp.high_pass(120)), studio.hall, 0.3)


def dark_choir(studio: Studio) -> np.ndarray:
    return _bed(studio, synth.choir(studio.notes("choir"), studio.length, studio.per_tick), 130, 0.6)


def slow_horns(studio: Studio) -> np.ndarray:
    dry = synth.horns(studio.notes("horns"), studio.length, studio.per_tick)
    wet = studio.reverberated(dsp.filtered(dry, dsp.high_pass(110)), studio.hall, 0.45)
    return studio.ducked(wet, "kick", 3, 0.2)


def string_pulse(studio: Studio) -> np.ndarray:
    dry = synth.spiccato(studio.notes("pulse"), studio.length, studio.per_tick)
    wet = studio.reverberated(dsp.filtered(dry, dsp.high_pass(110)), studio.room, 0.3)
    return studio.ducked(wet, "kick", 4, 0.12)


def choir_chant(studio: Studio) -> np.ndarray:
    dry = synth.chant(studio.notes("chant"), studio.length, studio.per_tick)
    wet = studio.reverberated(dsp.filtered(dry, dsp.high_pass(120)), studio.hall, 0.4)
    return studio.ducked(wet, "kick", 4, 0.15)


def low_toll(studio: Studio) -> np.ndarray:
    dry = synth.toll(studio.notes("toll"), studio.length, studio.per_tick)
    return studio.reverberated(dsp.filtered(dry, dsp.high_pass(90)), studio.hall, 0.5)


def stopped(layer: Layer, bars: Sequence[int]) -> Layer:
    """The last beat of these bars slows down like a tape that is stopped."""

    def play(studio: Studio) -> np.ndarray:
        result = layer(studio)
        for bar in bars:
            result = synth.tape_stop(result, studio.frame(bar * BAR + 3 * BAR // 4), studio.frame(BAR // 4))
        return result

    return play


# Transitions, around the loop point


def transitions(*, boom: float = 0.0, crash: float = 0.0, swell: float = 0.0, reverse: float = 0.0) -> Layer:
    """What lands on the first beat (`boom`, `crash`) and what leads into it (`swell`, `reverse`)."""

    def play(studio: Studio) -> np.ndarray:
        result = np.zeros((studio.length, 2))
        cymbal = sound("crash")
        if reverse:
            dsp.add(result, studio.length - len(cymbal), reverse * cymbal[::-1])
        if swell:  # The hall of the cymbal, backwards: it grows out of nothing.
            tail = np.zeros((studio.length, 2))
            dsp.add(tail, 0, cymbal[: dsp.frames(0.4)])
            tail = dsp.reverb(tail, studio.hall)[: studio.frame(BAR)][::-1]
            tail = tail * dsp.ramps(len(tail), 0, 0.01)[:, None]
            dsp.add(result, studio.length - len(tail), swell * tail / np.abs(tail).max())
        if crash:
            dsp.add(result, 0, crash * dsp.filtered_once(cymbal, dsp.low_pass(6000), tail=0.1))
        if boom:
            dsp.add(result, 0, boom * synth.impact())
        return studio.reverberated(dsp.filtered(result, dsp.high_pass(35)), studio.hall, 0.25)

    return play
