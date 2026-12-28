"""Phase 1 of the rap studio: one loop per style and variants that change one thing, to be judged by ear.

`usul-beat sound-test` writes them. All levels and patches here are start values, see
docs/design/rap-beat-maker.md.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from usul_worker.beat.song import BAR, Loop, Note
from usul_worker.engine import dsp, mix, synth
from usul_worker.engine.dsp import SR
from usul_worker.engine.sounds import sound
from usul_worker.pitch import tuned
from usul_worker.song_midi import write_midi
from usul_worker.sound_test_loops import LOOPS
from usul_worker.wav import encode_wav

MASTER_LUFS = -10.0
HEADROOM_DB = -4.0  # Peak of the sum of the stems.
ROUNDS = 2  # A listening file plays the loop twice, so the loop point is heard.
# How the 808 makes room for each kick.
BASS_DUCK = {"depth_db": 9.0, "hold": 0.035, "release": 0.13}

# Loudness of each stem before the master, in LUFS. They set the balance.
LEVELS = {
    "kick": -16.0,
    "snare": -17.5,
    "hats": -27.0,
    "percussion": -32.0,
    "808": -15.0,
    "pad": -24.0,
    "atmosphere": -31.0,
    "melody": -21.0,
    "counter": -29.0,
    "texture": -36.0,
    "transitions": -25.0,
}
DRUMS = ("kick", "snare", "hats", "percussion")
# Gain of a lane against the others of its stem, in dB.
LANE_DB = {"clap": -5.0, "open_hat": -3.0}
PIANO = {60: "piano-C4", 64: "piano-E4", 68: "piano-G#4", 72: "piano-C5", 76: "piano-E5"}


@dataclass(frozen=True)
class Setup:
    """What a variant may change. Each field moves one thing."""

    synth_drums: bool = False
    other_808: bool = False
    other_pad: bool = False
    other_melody: bool = False


@dataclass(frozen=True)
class Style:
    drums: dict[str, str]  # Lane: sound.
    drive: tuple[float, float]  # Saturation of the 808: in the loop, and in the variant.
    top_hz: float  # Low pass of the 808.
    hall_seconds: float
    variants: tuple[tuple[str, Setup, tuple[str, ...]], ...]  # Name, setup, changed stems.


STYLES = {
    "dark": Style(
        {
            "kick": "kick-round",
            "snare": "snare-dry",
            "clap": "clap-1",
            "closed_hat": "hat-short",
            "open_hat": "hat-open-modular",
            "snap": "snap",
        },
        (2.4, 7.0),
        2800,
        3.4,
        (
            ("2-drums-synth", Setup(synth_drums=True), DRUMS),
            ("3-808-hard", Setup(other_808=True), ("808",)),
            ("4-pad-glass", Setup(other_pad=True), ("pad",)),
            ("5-melody-piano", Setup(other_melody=True), ("melody",)),
        ),
    ),
    "hard": Style(
        {
            "kick": "kick-heavy",
            "snare": "snare-bright",
            "clap": "clap-2",
            "closed_hat": "hat-bright",
            "open_hat": "hat-open-closing",
        },
        (7.0, 2.0),
        6500,
        2.2,
        (
            ("2-drums-synth", Setup(synth_drums=True), DRUMS),
            ("3-808-soft", Setup(other_808=True), ("808",)),
            ("4-pad-wide", Setup(other_pad=True), ("pad",)),
            ("5-melody-metal", Setup(other_melody=True), ("melody",)),
        ),
    ),
}


class Renderer:
    """The stems of one style. A stem depends on the fields of the setup that are about it, and no others."""

    def __init__(self, style_id: str) -> None:
        self.id = style_id
        self.style = STYLES[style_id]
        self.loop: Loop = LOOPS[style_id]()
        self.per_tick = self.loop.seconds_per_tick
        self.length = round(self.loop.total_ticks * self.per_tick * SR)
        self.hall = dsp.impulse(self.style.hall_seconds, predelay=0.03, name="hall")
        self.room = dsp.impulse(0.7, predelay=0.008, name="room")

    def names(self) -> list[str]:
        present = set(self.loop.tracks) | {"texture", "transitions"}
        return [name for name in LEVELS if name in present]

    def stems(self, setup: Setup, names: Sequence[str] | None = None) -> dict[str, np.ndarray]:
        return {
            name: mix.at_loudness(self._stem(name, setup), LEVELS[name]) for name in names or self.names()
        }

    def starts(self, track: str) -> list[int]:
        return [synth.span(note, self.per_tick)[0] for note in self.loop.tracks.get(track, ())]

    def _room(self, dry: np.ndarray, room: np.ndarray, send: float) -> np.ndarray:
        wet = dsp.filtered(dsp.reverb(dry, room), dsp.high_pass(280), dsp.low_pass(7500))
        return dry + send * wet

    def _drums(self, notes: Sequence[Note], *, synthesized: bool) -> np.ndarray:
        result = np.zeros((self.length, 2))
        for note in notes:
            name = self.style.drums.get(note.lane, note.lane)
            samples = synth.synth_drum(name) if synthesized else sound(name)
            samples = tuned(samples, note.tune)
            gain = synth.level(note) * dsp.db(LANE_DB.get(note.lane, 0))
            dsp.add(result, synth.span(note, self.per_tick)[0], samples * gain)
        return result

    def _ducked(
        self, stem: np.ndarray, track: str, depth_db: float, release: float, hold: float = 0.035
    ) -> np.ndarray:
        gain = dsp.duck(self.length, self.starts(track), depth_db=depth_db, hold=hold, release=release)
        return stem * gain[:, None]

    def _stem(self, name: str, setup: Setup) -> np.ndarray:
        if name in DRUMS:
            return self._drum_stem(name, setup)
        return getattr(self, "_" + name.replace("808", "bass"))(setup)

    def _drum_stem(self, name: str, setup: Setup) -> np.ndarray:
        dry = self._drums(self.loop.tracks[name], synthesized=setup.synth_drums)
        if name == "kick":
            return dsp.filtered(dry, dsp.high_pass(30), dsp.peak(95, 2.5))
        if name == "snare":
            return self._room(dsp.filtered(dry, dsp.high_pass(110)), self.room, 0.18)
        if name == "hats":
            dry = self._ducked(dsp.filtered(dry, dsp.high_pass(450)), "snare", 3, 0.08)
            return self._room(dry, self.room, 0.06)
        return self._room(dsp.filtered(dry, dsp.high_pass(250)), self.room, 0.25)

    def _bass(self, setup: Setup) -> np.ndarray:
        drive = self.style.drive[setup.other_808]
        notes = self.loop.tracks["808"]
        voice = synth.bass(notes, self.length, self.per_tick, drive=drive, top_hz=self.style.top_hz)
        return self._ducked(dsp.stereo(voice), "kick", **BASS_DUCK)

    def _pad(self, setup: Setup) -> np.ndarray:
        instruments = {
            "dark": (synth.pad_warm, synth.pad_glass),
            "hard": (synth.pad_hollow, synth.pad_wide),
        }[self.id]
        dry = instruments[setup.other_pad](self.loop.tracks["pad"], self.length, self.per_tick)
        dry = dsp.filtered(dry, dsp.high_pass(200))
        if self.id == "hard":  # The second half is cut into eighth notes.
            first_half = synth.gate(self.length, self.per_tick, [0], open_ticks=4 * BAR)
            eighths = synth.gate(self.length, self.per_tick, range(4 * BAR, 8 * BAR, 240), open_ticks=170)
            dry = dry * np.maximum(first_half, eighths)[:, None]
        return self._ducked(self._room(dry, self.hall, 0.45), "kick", 3, 0.2)

    def _atmosphere(self, _setup: Setup) -> np.ndarray:
        low = synth.drone(self.loop.tracks["atmosphere"], self.length, self.per_tick)
        if self.id == "dark":
            noise = synth.air(self.length, low=1500, high=5000, periods=1, q=1.5, name="air")
            dry = low + 0.12 * noise
        else:
            noise = synth.air(self.length, low=500, high=6000, periods=3, q=6, name="space")
            dry = 0.7 * low + 0.35 * noise + 0.12 * synth.ring(self.length)
        dry = dsp.filtered(dry, dsp.high_pass(120))
        return self._ducked(self._room(dry, self.hall, 0.5), "kick", 3, 0.2)

    def _melody(self, setup: Setup) -> np.ndarray:
        notes = self.loop.tracks["melody"]
        if self.id == "hard":
            play = synth.metal if setup.other_melody else synth.lead
            dry = play(notes, self.length, self.per_tick)
        elif setup.other_melody:
            zones = {pitch: sound(name) for pitch, name in PIANO.items()}
            dry = synth.sampled(notes, self.length, self.per_tick, zones)
        else:
            dry = synth.bell(notes, self.length, self.per_tick)
        dry = dsp.filtered(dry, dsp.high_pass(220))
        repeats = dsp.echo(dry, 0.75 * 60 / self.loop.bpm, feedback=0.45, hz=2800)
        return self._room(dry + 0.22 * repeats, self.hall, 0.35)

    def _counter(self, _setup: Setup) -> np.ndarray:
        play = synth.breath if self.id == "dark" else synth.blips
        dry = dsp.filtered(play(self.loop.tracks["counter"], self.length, self.per_tick), dsp.high_pass(320))
        repeats = dsp.echo(dry, 0.5 * 60 / self.loop.bpm, feedback=0.4, hz=3500)
        return self._room(dry + 0.3 * repeats, self.hall, 0.6)

    def _texture(self, _setup: Setup) -> np.ndarray:
        if self.id == "dark":
            return synth.vinyl(self.length)
        glitches = self._drums(self.loop.tracks["texture"], synthesized=False)
        static = synth.radio(self.length, self.per_tick)
        static /= np.abs(static).max()
        return dsp.filtered(self._room(glitches + 0.25 * static, self.hall, 0.3), dsp.high_pass(300))

    def _transitions(self, _setup: Setup) -> np.ndarray:
        """Around the loop point: something that climbs into it and something that lands on it."""
        result = np.zeros((self.length, 2))
        bar = BAR * self.per_tick

        def peak_one(samples: np.ndarray) -> np.ndarray:
            return samples / np.abs(samples).max()

        riser = peak_one(synth.riser(bar))
        crash = sound("crash")
        dsp.add(result, self.length - len(riser), 0.45 * riser)
        dsp.add(result, self.length - len(crash), 0.4 * crash[::-1])
        if self.id == "dark":
            dsp.add(result, 0, 0.5 * dsp.filtered_once(crash, dsp.low_pass(6000), tail=0.1))
        else:
            dsp.add(result, 0, 0.45 * crash)
            dsp.add(result, 0, 0.6 * peak_one(synth.impact()))
            dsp.add(result, 0, 0.3 * peak_one(synth.downlifter(bar)))
        return self._room(dsp.filtered(result, dsp.high_pass(120)), self.hall, 0.25)


@dataclass(frozen=True)
class Rendered:
    loop: Loop
    stems: dict[str, np.ndarray]  # Of the main loop, after the gain that gives the headroom.
    files: dict[str, np.ndarray]  # Name: one round of the loop, mastered and at the common loudness.
    variant_stems: dict[str, dict[str, np.ndarray]]  # Name: only the stems that differ from the main loop.
    premix_gain: float
    drive_db: float


def render_style(style_id: str) -> Rendered:
    """One style, not yet at the common loudness of all files."""
    renderer = Renderer(style_id)
    stems = renderer.stems(Setup())
    gain = dsp.db(HEADROOM_DB) / np.abs(mix.total(stems)).max()
    stems = {name: stem * gain for name, stem in stems.items()}
    premix = mix.total(stems)
    drive = mix.drive_for(premix, MASTER_LUFS)

    files = {"1-main": mix.master(premix, drive)}
    variant_stems = {}
    for name, setup, changed in renderer.style.variants:
        present = [stem for stem in changed if stem in stems]
        new = {stem: value * gain for stem, value in renderer.stems(setup, present).items()}
        variant_stems[name] = new
        # The same gains and the same master as the main loop, so that one thing differs.
        files[name] = mix.master(mix.total(stems | new), drive)

    behind = mix.total({name: stem for name, stem in stems.items() if name not in (*DRUMS, "808")})
    files["0-background"] = mix.master(behind, mix.drive_for(behind, MASTER_LUFS))
    return Rendered(renderer.loop, stems, files, variant_stems, gain, drive)


def matched(rendered: dict[str, Rendered]) -> float:
    """Brings every file to the loudness of the quietest one, by turning down. Returns that loudness."""
    levels = {
        (style, name): mix.measured(audio)
        for style, each in rendered.items()
        for name, audio in each.files.items()
    }
    target = min(levels.values())
    for (style, name), level in levels.items():
        rendered[style].files[name] *= dsp.db(target - level)
    return target


def render_all() -> dict[str, Rendered]:
    """Both styles, with every file at the same loudness."""
    rendered = {style: render_style(style) for style in STYLES}
    matched(rendered)
    return rendered


def write_sound_test(directory: Path, rendered: dict[str, Rendered]) -> None:
    for style, result in rendered.items():
        folder = directory / style
        (folder / "stems").mkdir(parents=True, exist_ok=True)
        for name, audio in sorted(result.files.items()):
            (folder / f"{name}.wav").write_bytes(encode_wav(np.tile(audio, (ROUNDS, 1))))
        (folder / "loop.wav").write_bytes(encode_wav(result.files["1-main"]))
        (folder / "loop.mid").write_bytes(write_midi(result.loop))
        for name, stem in result.stems.items():
            (folder / "stems" / f"{name}.wav").write_bytes(encode_wav(stem))
