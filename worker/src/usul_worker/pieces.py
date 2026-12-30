"""The unit of work of a render: one instrument in one part of a song.

A piece holds everything that decides its samples, so equal pieces sound the same and are rendered once: in a
loop, in the song around it, in its stems, and in the next version of the song.
"""

import hashlib
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from typing import Any, Protocol

import numpy as np

from usul_worker.beat.song import BAR, Loop, Note
from usul_worker.engine import dsp, instruments, layers
from usul_worker.engine.dsp import SR
from usul_worker.engine.layers import Layer, Studio

TAIL_BARS = 2
PADS = {
    "pad-warm": layers.warm_pad,
    "pad-choir": layers.choir_pad,
    **{name: layers.pad(name) for name in instruments.PADS},
}
# The lanes of the kit that a drum track plays.
LANES = {"kick": ("kick",), "snare": ("snare", "clap"), "hats": ("closed_hat", "open_hat"), "percussion": ()}
DRUM_LAYERS = {
    "kick": layers.kick,
    "snare": layers.snare,
    "hats": layers.hats,
    "percussion": layers.percussion,
}
LAYERS: Mapping[str, Layer] = {
    "atmosphere": layers.drone,
    "melody": layers.bell_melody,
    "brass": layers.brass_motif,
    "groan": layers.metal_groan,
    "strings": layers.string_motif,
    "growl": layers.low_growl,
    "piano": layers.dark_piano,
    "choir": layers.dark_choir,
    "horns": layers.slow_horns,
    "pulse": layers.string_pulse,
    "chant": layers.choir_chant,
    "toll": layers.low_toll,
    "counter": layers.glass_counter,
    "pluck": layers.soft_pluck,
    "vinyl": layers.vinyl,
    "haze": layers.haze,
}
# Tracks that any instrument can play. The song names it.
PLAYED = ("lead", "keys", "second")
# The track whose hits an instrument makes room for. It is part of the piece.
KICKED = ("808", "pad", "atmosphere", "brass", "strings", "choir", "horns", "pulse", "chant", "keys")
DUCKED_BY = {"hats": "snare", **dict.fromkeys(KICKED, "kick")}
# These know no note lengths and would go on into the tail.
ENDLESS = ("atmosphere", "vinyl")


def frames(bars: float, per_tick: float) -> int:
    return round(bars * BAR * per_tick * SR)


@dataclass(frozen=True)
class Piece:
    track: str
    sound: tuple[tuple[str, Any], ...]  # The kit of a drum track, the patch of an 808, the id of a pad.
    notes: tuple[Note, ...]
    ducked_by: tuple[Note, ...]
    bpm: int
    bars: int  # Without the tail.
    hall_seconds: float
    tail: int = TAIL_BARS

    @property
    def key(self) -> str:
        return hashlib.sha256(repr(self).encode()).hexdigest()

    @property
    def per_tick(self) -> float:
        return self._loop().seconds_per_tick

    def _loop(self) -> Loop:
        # Only what the piece names: an instrument that listens to another track has to say so in DUCKED_BY.
        tracks = {self.track: self.notes}
        if self.ducked_by:
            tracks[DUCKED_BY[self.track]] = self.ducked_by
        return Loop(self.track, self.track, self.bpm, self.bars + self.tail, tracks)

    def _layer(self) -> Layer:
        sound = dict(self.sound)
        if self.track in DRUM_LAYERS:
            return DRUM_LAYERS[self.track](sound)
        if self.track == "808":
            return layers.bass(**sound)
        if self.track == "pad":
            return PADS.get(sound["pad"], layers.warm_pad)
        if self.track in PLAYED:
            return layers.played(self.track, sound["instrument"])
        return LAYERS[self.track]

    def render(self, opened: Callable[[Studio], Studio] = lambda studio: studio) -> np.ndarray:
        """Frames x 2 with the tail, not yet at its level. `opened` is for the preview of the editor."""
        studio = opened(_studio(self._loop(), self.hall_seconds))
        stem = self._layer()(studio)
        if self.track in ENDLESS:
            end = frames(self.bars, studio.per_tick)
            gain = np.zeros(len(stem))
            gain[:end] = dsp.ramps(end, 0.02, 0.4)
            stem = stem * gain[:, None]
        return stem.astype(np.float32)


_halls: dict[float, tuple[np.ndarray, np.ndarray]] = {}


def _studio(loop: Loop, hall_seconds: float) -> Studio:
    """The rooms are the same for every piece of a song, so they are made once."""
    if hall_seconds not in _halls:
        if len(_halls) > 3:
            _halls.clear()
        made = Studio(loop, hall_seconds)
        _halls[hall_seconds] = (made.hall, made.room)
        return made
    return Studio(loop, hall_seconds, rooms=_halls[hall_seconds])


Load = Callable[[Piece], np.ndarray]


class Bench(Protocol):
    """Where pieces are rendered and kept."""

    def prepare(self, pieces: Iterable[Piece]) -> None:
        """Renders the pieces that do not exist yet."""
        ...

    def load(self, piece: Piece) -> np.ndarray: ...

    def each(self, function: Callable[[Load, Any], Any], items: Iterable[Any]) -> list[Any]:
        """The results in the order of the items. The function must be importable by name."""
        ...


class OneBench:
    """In this process, one after another. The pieces live as long as the bench."""

    def __init__(self) -> None:
        self._made: dict[str, np.ndarray] = {}

    def prepare(self, pieces: Iterable[Piece]) -> None:
        for piece in pieces:
            self.load(piece)

    def load(self, piece: Piece) -> np.ndarray:
        key = piece.key
        if key not in self._made:
            self._made[key] = piece.render()
        return self._made[key]

    def each(self, function: Callable[[Load, Any], Any], items: Iterable[Any]) -> list[Any]:
        return [function(self.load, item) for item in items]
