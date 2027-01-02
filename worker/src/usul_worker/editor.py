"""What the page needs from the engine while a person edits a song: its notes, and the sound of a part.

Runs in the browser, next to usul_worker.browser. The kick is ducked into many tracks, and that is a part of
their rendered pieces. For a song it stays so, sample for sample. The preview takes the ducking out of the
pieces and applies it last, so that a new kick costs one piece and not six.
"""

import json
from collections import OrderedDict
from collections.abc import Callable, Iterable, Mapping
from dataclasses import replace
from functools import cached_property
from typing import Any

import numpy as np

from usul_worker.beat import edited
from usul_worker.beat.arrange import Part, Song
from usul_worker.beat.choice import AUTO, FINISH, POLISHED, layer_of, song_with
from usul_worker.beat.rap import roll_notes
from usul_worker.beat.song import BAR, Note
from usul_worker.beat.style import Style
from usul_worker.beat.writing import SCALES, written_for
from usul_worker.engine import dsp, layers, mix, synth
from usul_worker.pieces import DUCKED_BY, PLAYED, Load, Piece, frames
from usul_worker.song_job import KEYS
from usul_worker.song_render import (
    HEADROOM_DB,
    MASTER_LUFS,
    _bus,
    _loudness,
    _PartWork,
    _piece,
    _pieces_of,
    _wrapped,
    gains_of,
)

# What a track is called among the sounds, where its name is not that of its sound.
SOUND_NAMES = {"atmosphere": "drone", "melody": "bell", "counter": "glass"}
# As a person thinks of a beat: what it is remembered by comes first.
LAYER_ORDER = ("melody", "counter", "pad", "atmosphere", "texture")
KEPT = 200_000_000  # Bytes of pieces. An edit replaces one or two, and an undo wants the old ones back.
SILENT = 1e-3  # Of a single sound, where it is cut off.


class _OpenStudio(layers.Studio):
    """Notes the ducking under the kick instead of applying it."""

    def __init__(self, studio: layers.Studio) -> None:
        super().__init__(studio.loop, 0, rooms=(studio.hall, studio.room))
        self.ducking: list[dict[str, float]] = []

    def ducked(
        self, stem: np.ndarray, track: str, depth_db: float, release: float, hold: float = 0.035
    ) -> np.ndarray:
        if track != "kick":
            return super().ducked(stem, track, depth_db, release, hold)
        self.ducking.append({"depth_db": depth_db, "hold": hold, "release": release})
        return stem


class Preview:
    """A bench whose pieces can still change their ducking. They sound like those of a song."""

    def __init__(self) -> None:
        self._made: OrderedDict[str, tuple[np.ndarray, list[dict[str, float]]]] = OrderedDict()

    def load(self, piece: Piece) -> np.ndarray:
        audio, ducking = self.made(piece)
        starts = [synth.span(note, piece.per_tick)[0] for note in piece.ducked_by]
        if DUCKED_BY.get(piece.track) == "kick" and starts:
            for shape in ducking:
                audio = audio * dsp.duck(len(audio), starts, **shape)[:, None]
        return audio

    def made(self, piece: Piece) -> tuple[np.ndarray, list[dict[str, float]]]:
        """Without the ducking under the kick, and what that would be."""
        plain = replace(piece, ducked_by=()) if DUCKED_BY.get(piece.track) == "kick" else piece
        if plain.key not in self._made:
            studio: list[_OpenStudio] = []

            def opened(of: layers.Studio) -> layers.Studio:
                studio.append(_OpenStudio(of))
                return studio[0]

            self._made[plain.key] = (plain.render(opened), studio[0].ducking)
            while len(self._made) > 1 and sum(audio.nbytes for audio, _ in self._made.values()) > KEPT:
                self._made.popitem(last=False)
        self._made.move_to_end(plain.key)
        return self._made[plain.key]

    def prepare(self, pieces: Iterable[Piece]) -> None:
        for piece in pieces:
            self.load(piece)

    def each(self, function: Callable[[Load, Any], Any], items: Iterable[Any]) -> list[Any]:
        return [function(self.load, item) for item in items]


class Editor:
    """One open song."""

    def __init__(self, style: Style, payload: Mapping[str, Any]) -> None:
        """`payload` is that of a request, with the tempo and key of the finished song."""
        self._style, self._payload = style, payload
        self._polished = payload["layers"].get(FINISH) == POLISHED
        self._preview = Preview()
        self._gains: dict[tuple[bool, str], float] = {}
        self._last: tuple[str, Song] | None = None

    @cached_property
    def generated(self) -> dict:
        """What the seed and the choices give."""
        payload = self._payload

        def song(length: str) -> Song:
            chosen = {layer: sound for layer, sound in payload["layers"].items() if sound != AUTO}
            tonic = KEYS.index(payload["key"])
            return song_with(self._style, payload["seed"], length, chosen, bpm=payload["bpm"], tonic=tonic)

        length = payload["length"]
        return edited.write(self._style, song(length), None if length == "loop" else song("loop"))

    @cached_property
    def _opened(self) -> edited.Edited:
        data = self._payload.get("song") or self.generated
        return edited.read(data, self._style.id, self._payload["seed"])

    def open(self) -> str:
        """The notes as they are now and as they were generated, and what can be added to them."""
        beat = self._opened.song.beat
        return json.dumps(
            {
                "song": self._opened.data,
                "generated": self.generated,
                "scale": sorted((beat.tonic + step) % 12 for step in SCALES[beat.mode]),
                "rolls": self._rolls(),
                "layers": [self._layers(index) for index in range(len(self._opened.song.parts))],
            }
        )

    def _layers(self, index: int) -> list[dict[str, str]]:
        """What can play in a part beside drums and 808: every track that the song has somewhere, as it is or
        as it was generated. A second melody can be written into any song.
        """
        parts = self._opened.song.parts
        part = parts[index]
        played = [each.tracks for each in parts if each.section.other_groove == part.section.other_groove]
        played += [
            {name: notes for name, notes in each["tracks"].items() if notes}
            for each in self.generated["song"]["parts"]
            if each["switched"] == part.section.other_groove
        ]
        motif = ""
        if self._payload["layers"].get("melody", AUTO) == AUTO:
            motif = written_for(self._style, self._payload["seed"]).music[part.beat.colour].motif_track
        found = [
            (track, layer_of(track, motif), self._sound_name(track, part))
            for track in dict.fromkeys(name for tracks in played for name in tracks)
            if track not in edited.DRUM_TRACKS and track != "808"
            # An instrument that this part has no sound for cannot play in it.
            if track not in PLAYED or track in part.beat.sounds
        ]
        if not any(layer == "counter" for _, layer, _ in found):
            found.append(("counter", "counter", SOUND_NAMES["counter"]))
        found.sort(key=lambda each: LAYER_ORDER.index(each[1]))
        return [dict(zip(("track", "layer", "sound"), each, strict=True)) for each in found]

    def _sound_name(self, track: str, part: Part) -> str:
        if track == "pad":
            return self._opened.song.pad or "pad-warm"
        return part.beat.sounds[track] if track in PLAYED else SOUND_NAMES.get(track, track)

    def _rolls(self) -> list[list[list[float]]]:
        """Each as (tick, length, velocity, tune) from its first step. Those of all grooves of the style."""
        rolls = dict.fromkeys(
            roll for groove in self._style.grooves.values() for roll in groove.rolls if roll.steps <= 4
        )
        return [
            [[note.tick, note.length, note.velocity, note.tune] for note in roll_notes(0, 0, roll)]
            for roll in sorted(rolls, key=lambda roll: (roll.steps, -roll.every, roll.velocity, roll.tune))
        ]

    def gains(self) -> str:
        """Of every track of the song and of its loop, as it was opened. An edit is saved with them."""
        songs = (self._opened.song, self._opened.loop)
        measured = [None if each is None else gains_of(self._style, each, self._preview) for each in songs]
        return json.dumps(
            [None if of is None else {"main": of[False], "switch": of[True]} for of in measured]
        )

    def _song(self, data: str) -> Song:
        """The same one is asked for once for each piece."""
        if self._last is None or self._last[0] != data:
            self._last = (data, edited.read(json.loads(data), self._style.id, self._payload["seed"]).song)
        return self._last[1]

    def prepare(self, data: str, index: int, number: int) -> bool:
        """Renders one piece of a part. Between two the page can change its mind. False at the end."""
        song = self._song(data)
        style = written_for(self._style, song.beat.seed)
        pieces = list(_pieces_of(style, song, song.parts[index]).values())
        if number < len(pieces):
            self._preview.made(pieces[number])
        return number + 1 < len(pieces)

    def part(self, data: str, index: int) -> bytes:
        """A part of the song `data` as a loop: interleaved stereo, 32 bit floats, not mastered."""
        song = self._song(data)
        audio = self._mixed(song, index) * self._drive
        return mix._soft_clip(audio).astype("<f4").tobytes()

    @cached_property
    def _drive(self) -> float:
        """Brings the hook, as it was opened, near the loudness that the master gives it."""
        song = self._opened.song
        hook = next(number for number, part in enumerate(song.parts) if part.name == "hook")
        return dsp.db(MASTER_LUFS + HEADROOM_DB / 2 - mix.measured(self._mixed(song, hook)))

    def _mixed(self, song: Song, index: int) -> np.ndarray:
        style = written_for(self._style, song.beat.seed)
        part = song.parts[index]
        # What leads out of a part makes no sense in a loop.
        entry = replace(part.entry, end=())
        pieces = _pieces_of(style, song, part)
        per_tick = song.flat().seconds_per_tick
        gains = {track: self._gain(part.section.other_groove, track, song) for track in pieces}
        work = _PartWork(part.section, entry, pieces, gains, per_tick, False, self._polished)
        return _wrapped(_bus(self._preview.load, work), frames(part.section.bars, per_tick))

    def _gain(self, other: bool, track: str, song: Song) -> float:
        """The one of the song as it was opened. Only a track that it did not have follows its notes."""
        if track in (given := (self._opened.song.gains or {}).get(other, {})):
            return given[track]
        if (other, track) not in self._gains:
            opened = self._measured(self._opened.song, other, track)
            if opened is None:
                return self._measured(song, other, track) or 0.0
            self._gains[other, track] = opened
        return self._gains[other, track]

    def _measured(self, song: Song, other: bool, track: str) -> float | None:
        """As in a song: from the hook or the switch, or the first part that has the track."""
        having = [p for p in song.parts if p.section.other_groove == other and track in p.tracks]
        if not having:
            return None
        part = min(having, key=lambda each: each.name not in ("hook", "switch"))
        style = written_for(self._style, song.beat.seed)
        return self._level(style, part, _pieces_of(style, song, part)[track])

    def _level(self, style: Style, part: Part, piece: Piece) -> float:
        wanted = style.level_of(part.beat.groove, part.beat.colour, piece.track)
        return dsp.db(wanted - _loudness(self._preview.load, piece))

    def sound(self, index: int, track: str, lane: str, pitch: int) -> bytes:
        """One hit or one note, for a key that is pressed. The form is that of part()."""
        song = self._opened.song
        part: Part = song.parts[index]
        style = written_for(self._style, song.beat.seed)
        note = Note(0, BAR if pitch else 1, pitch, 110, lane)
        hall = style.hall_of(part.beat.colour)
        piece = _piece(track, style, part.beat, song.pad, {track: (note,)}, 1, hall, tail=1)
        # A track that the song does not have yet has no level. Then it is as loud as its notes will make it.
        gain = self._gain(part.section.other_groove, track, song) or self._level(style, part, piece)
        audio = piece.render() * gain * self._drive
        loud = np.flatnonzero(np.abs(audio).max(axis=1) > SILENT)
        audio = audio[: loud[-1] + 1] if len(loud) else audio[:1]
        audio = audio * dsp.ramps(len(audio), 0, 0.01)[:, None]
        return mix._soft_clip(audio).astype("<f4").tobytes()
