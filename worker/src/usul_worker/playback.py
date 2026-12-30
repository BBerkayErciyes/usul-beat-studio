"""Single notes for a page that adds them up, see docs/design/pro-editor.md.

A track of a part is the sum of its notes as long as nothing in it depends on the place or the number of a
note. Then the page can take one note out and put another one in without a render. The page gets the numbers
of the engine (filters, ducking, master) from here, so that they are written down once.
"""

import json
from dataclasses import replace
from typing import Any

import numpy as np

from usul_worker.beat import edited
from usul_worker.beat.arrange import Part, Song
from usul_worker.beat.song import Note
from usul_worker.beat.writing import written_for
from usul_worker.editor import Editor, Preview
from usul_worker.engine import dsp, instruments, mix, synth
from usul_worker.engine.dsp import SR
from usul_worker.pieces import DRUM_LAYERS, DUCKED_BY, PLAYED, TAIL_BARS, frames
from usul_worker.song_render import (
    BREATH_HZ,
    BREATHING,
    CLOSED_HZ,
    HEADROOM_DB,
    MASTER_LUFS,
    MOTIFS,
    MUSIC,
    OPENED_HZ,
    _kit,
    _piece,
    _pieces_of,
)

# Tracks that are the sum of their notes. tests/test_playback.py proves it for each. The others take phases by
# the number of a note or move a filter over the whole part, so they are rendered as a whole.
SUMS = (*DRUM_LAYERS, "808", *PLAYED, "melody", "counter", "pluck", "groan", "growl")
SILENT = 10 ** (-100 / 20)  # Against the peak of a voice, where it is cut off.
LOUDEST = 127
LONGEST_BARS = 16


class Playback(Editor):
    """An open song whose parts are put together outside of Python."""

    def __init__(self, *of: Any) -> None:
        super().__init__(*of)
        self._reach: dict[str, int] = {}  # Bars that a voice of a track needs.

    def _part_of(self, data: str, index: int) -> tuple[Song, Part]:
        song = edited.read(json.loads(data), self._style.id, self._payload["seed"]).song
        return song, song.parts[index]

    def describe(self, data: str, index: int) -> str:
        """What the page has to know to put a part together."""
        song, part = self._part_of(data, index)
        per_tick = song.flat().seconds_per_tick
        section, tracks = part.section, {}
        swept = BREATHING if section.breathe_bars else MUSIC if section.filter else ()
        for track in part.tracks:
            gain, filters = 1.0, []
            if section.voice_room and track in MUSIC:  # As in song_render._bus.
                gain = dsp.db(-2)
                filters = [dsp.peak(2200, -6, 0.6), *([dsp.low_pass(1800)] if track in MOTIFS else [])]
            tracks[track] = {
                "sums": track in SUMS,
                "duckedBy": DUCKED_BY.get(track),
                "gain": gain,
                "filters": filters,
                "swept": track in swept,
            }
        return json.dumps(
            {
                "perTick": per_tick,
                "frames": frames(part.section.bars, per_tick),
                "long": frames(part.section.bars + TAIL_BARS, per_tick),
                "sweep": self._sweep(part),
                "hits": self._hits(part),
                "tracks": tracks,
            }
        )

    def _sweep(self, part: Part) -> dict[str, float] | None:
        """The low pass that moves in this part, as in song_render._bus. No section has both kinds."""
        section = part.section
        if section.breathe_bars:
            low, high = BREATH_HZ
            return {"low": low, "high": high, "turns": section.bars // section.breathe_bars}
        if section.filter:
            low, high = (CLOSED_HZ, OPENED_HZ) if section.filter == "opens" else (OPENED_HZ, CLOSED_HZ)
            return {"low": low, "high": high, "turns": 0}
        return None

    def _hits(self, part: Part) -> dict[str, int]:
        """The frames that each hat sounds without its room: that long a snare after it matters."""
        kit = _kit(part.beat)
        lengths = {}
        for lane in {note.lane for note in part.tracks.get("hats", ())} | {"closed_hat", "open_hat"}:
            sound = np.abs(instruments.drum(kit.get(lane, lane))).max(axis=1)
            lengths[lane] = int(np.flatnonzero(sound > SILENT * sound.max())[-1]) + 1
        return lengths

    def whole(self, data: str, index: int, track: str) -> list:
        """A track of a part with its tail, without its ducking under the kick, and what that ducking is."""
        song, part = self._part_of(data, index)
        style = written_for(self._style, song.beat.seed)
        piece = _pieces_of(style, song, part)[track]
        gain = self._gain(part.section.other_groove, track, song)
        audio, ducking = self._preview.plain(piece)
        if DUCKED_BY.get(track) != "kick":  # The haze would duck too, but it is not told of the kick.
            ducking = []
        return [audio.astype("<f4").tobytes(), json.dumps({"ducking": ducking, "gain": gain})]

    def voice(self, index: int, track: str, notes: str, ducked_by: str) -> bytes:
        """The sound of one note, or of one phrase of the 808, from its start.

        It is as loud as it can be, except for the 808, whose distortion follows its level. The notes keep
        their ticks, because a length in frames depends on them. A phrase that is cut off by the next one ends
        with the note that does so, at velocity 0.
        """
        song = self._opened.song
        part = song.parts[index]
        style = written_for(self._style, song.beat.seed)
        played = tuple(Note(*note) for note in json.loads(notes))
        if track != "808":
            played = tuple(replace(note, velocity=LOUDEST) for note in played)
        near = tuple(Note(tick, 1) for tick in json.loads(ducked_by))
        hall = style.hall_of(part.beat.colour)
        of = {track: played, **({DUCKED_BY[track]: near} if near else {})}
        per_tick = song.flat().seconds_per_tick
        start = synth.span(played[0], per_tick)[0]
        lasting = max(note.tick + note.length for note in played) - played[0].tick
        bars = max(self._reach.get(track, 1), -(-lasting // (4 * 480)))
        while True:
            piece = _piece(track, style, part.beat, song.pad, of, bars, hall, tail=0)
            audio = np.roll(Preview().plain(piece)[0], -start, axis=0)
            level = np.abs(audio).max(axis=1)
            loud = np.flatnonzero(level > SILENT * level.max())
            end = int(loud[-1]) + 1 if len(loud) else 1
            # A piece is a circle: what is too long for it comes back at its start.
            if end < 0.98 * len(audio) or bars >= LONGEST_BARS:
                break
            bars = min(2 * bars, LONGEST_BARS)
        self._reach[track] = max(self._reach.get(track, 1), bars if lasting < 4 * 480 else 1)
        return audio[:end].astype("<f4").tobytes()

    def level(self, exact: bool) -> str:
        """The factors before and after the master of a part, from the hook as it was opened."""
        song = self._opened.song
        hook = next(number for number, part in enumerate(song.parts) if part.name == "hook")
        premix = self._mixed(song, hook)
        if not exact:
            lufs = mix.measured(premix)
            return json.dumps({"drive": dsp.db(MASTER_LUFS - HEADROOM_DB / 2 - lufs), "trim": 1.0})
        head = dsp.db(HEADROOM_DB) / np.abs(premix).max()
        drive = dsp.db(mix.drive_for(premix * head, MASTER_LUFS))
        over = dsp.true_peak(mastered(premix * head * drive)) / dsp.db(mix.CEILING_DB)
        return json.dumps({"drive": head * drive, "trim": 1 / max(over, 1.0)})

    def forget(self) -> None:
        """The page keeps what it got."""
        self._preview = Preview()


def mastered(driven: np.ndarray) -> np.ndarray:
    """mix.master() without its last step, which looks at the whole file."""
    loop = dsp.saturated(mix._prepared(driven), mix._soft_clip)
    return dsp.limited(loop, dsp.db(mix.CEILING_DB - 0.3))


def master_numbers() -> str:
    """The numbers of the master, for the mixer of the page."""
    size = 2 * dsp.REACH + 1

    def kernel(offset: float) -> list[float]:
        """What reads a signal `offset` frames later, as weights of the frames from -REACH to REACH."""
        spectrum = dsp._kernel(offset, 256)
        around = np.fft.irfft(spectrum, 256)
        return [float(around[-step % 256]) for step in range(-(size // 2), size // 2 + 1)]

    return json.dumps(
        {
            "low": [dsp.high_pass(25)],
            "side": [dsp.high_pass(120), dsp.high_pass(120)],
            "knee": mix.KNEE,
            "later": [kernel(quarter) for quarter in dsp.QUARTERS],
            "earlier": [kernel(-quarter) for quarter in dsp.QUARTERS],
            "ceiling": dsp.db(mix.CEILING_DB - 0.3),
            "look": dsp.frames(0.004),
            "release": 50 / SR,
        }
    )
