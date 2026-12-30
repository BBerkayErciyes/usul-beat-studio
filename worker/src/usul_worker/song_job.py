"""From a request of the studio to its files. No broker and no storage here; the browser uses it too."""

import hashlib
import json
import zipfile
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from usul_worker.beat.arrange import LENGTHS, Song
from usul_worker.beat.choice import AUTO, CHOICES, FINISH, POLISHED, song_with
from usul_worker.beat.edited import Edited, EditError, read
from usul_worker.beat.song import BAR
from usul_worker.beat.style import Style
from usul_worker.pieces import Bench, OneBench
from usul_worker.song_midi import write_midi
from usul_worker.song_render import render_hook_loop, render_loop_stems, render_song, render_stems
from usul_worker.wav import encode_wav

# Covers the notes and the sound of a song. A change of either is a new version.
SONG_VERSION = "song-v3"
KEYS = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
# Stems are written this far down, so that a loud instrument alone does not clip. They still add up.
STEM_GAIN = 0.5


@dataclass(frozen=True, slots=True)
class SongRequest:
    job_id: str
    style_id: str
    bpm: int | None  # None: from the seed.
    tonic: int | None  # Pitch class, 0 is C. None: from the seed.
    length: str  # One of LENGTHS.
    seed: int
    model_version: str
    layers: Mapping[str, str] = field(default_factory=dict)  # Without the ones on auto.
    # The notes that a person has changed. They are played instead of what the rest of the request gives.
    edited: Edited | None = None


@dataclass(frozen=True, slots=True)
class SongFiles:
    bpm: int
    key: str
    midi: bytes
    wav: bytes  # The song, or the loop.
    loop: bytes | None  # The loop next to a song.
    metadata: bytes  # beat.json.


class RequestError(ValueError):
    """The style cannot make what was asked for."""


def check(request: SongRequest, style: Style) -> None:
    low, high = style.tempo
    if request.length not in LENGTHS:
        raise RequestError(f"there is no length {request.length}")
    if request.bpm is not None and not low <= request.bpm <= high:
        raise RequestError(f"the tempo of this style is {low} to {high}")
    if unknown := set(request.layers) - set(CHOICES):
        raise RequestError(f"there is no layer {min(unknown)}")
    _composed(request, style, "loop")


def _polished(request: SongRequest) -> bool:
    return request.layers.get(FINISH) == POLISHED


def _composed(request: SongRequest, style: Style, length: str) -> Song:
    if request.edited:
        return _edited(request, request.edited, style, length)
    try:
        return song_with(style, request.seed, length, request.layers, bpm=request.bpm, tonic=request.tonic)
    except ValueError as error:
        raise RequestError(str(error)) from error


def _edited(request: SongRequest, edited: Edited, style: Style, length: str) -> Song:
    whole = edited.song
    if (request.bpm, request.tonic) != (whole.beat.bpm, whole.beat.tonic):
        raise RequestError("the tempo and key of the notes are not those of the request")
    if (edited.loop is None) != (request.length == "loop"):
        raise RequestError("a song has a loop next to it, and a loop has none")
    for part in (*whole.parts, *(edited.loop.parts if edited.loop else ())):
        if part.beat.groove not in style.grooves or part.beat.sounds["808"] not in style.bass_patches:
            raise RequestError("the notes are not from this style")
    return edited.loop if edited.loop and length == "loop" else whole


def edited_from(payload: Mapping[str, Any]) -> Edited | None:
    """The song of a message, which has the form of its schema."""
    if payload.get("song") is None:
        return None
    try:
        return read(payload["song"], payload["styleId"], int(payload["seed"]))
    except EditError as error:
        raise RequestError(str(error)) from error


class SongMaker:
    """Makes the files of a request. What a bench has rendered once is used again."""

    def __init__(self, bench: Bench | None = None) -> None:
        self._bench = bench

    def loop(self, request: SongRequest, style: Style) -> bytes:
        return encode_wav(
            render_hook_loop(
                style, _composed(request, style, "loop"), self._bench, polished=_polished(request)
            )
        )

    def song(self, request: SongRequest, style: Style, loop: bytes) -> SongFiles:
        """`loop` is what loop() has given for the same request."""
        song = _composed(request, style, request.length)
        is_loop = request.length == "loop"
        midi = write_midi(song.flat())
        wav = loop if is_loop else encode_wav(self._song(request, style, song))
        key = KEYS[song.beat.tonic]
        metadata = {
            "format_version": 9 if request.edited else 8,
            "model_version": request.model_version,
            "style": {"id": style.id, "name": style.name},
            "seed": request.seed,
            "bpm": song.beat.bpm,
            "key": key,
            "mode": song.beat.mode,
            "length": request.length,
            "layers": {layer: request.layers.get(layer, AUTO) for layer in CHOICES},
            "seconds": round(song.bars * BAR * song.flat().seconds_per_tick, 3),
            "groove": song.beat.groove,
            "sounds": dict(song.beat.sounds),
            "sections": _sections(song),
            "midi": _named(midi),
            "wav": _named(wav),
            "loop": None if is_loop else _named(loop),
        }
        if request.edited:
            metadata["song"] = request.edited.data
        content = (json.dumps(metadata, indent=2) + "\n").encode()
        return SongFiles(song.beat.bpm, key, midi, wav, None if is_loop else loop, content)

    def _song(self, request: SongRequest, style: Style, song: Song):
        return render_song(style, song, self._bench, polished=_polished(request)).mix

    def stems(self, request: SongRequest, style: Style, path: Path) -> list[str]:
        """Writes a zip file and returns the names in it."""
        song = _composed(request, style, request.length)
        render = render_loop_stems if request.length == "loop" else render_stems
        return _write_stems(path, render(style, song, self._bench, polished=_polished(request)))

    def tempo_and_key(self, request: SongRequest, style: Style) -> tuple[int, str]:
        beat = _composed(request, style, "loop").beat
        return beat.bpm, KEYS[beat.tonic]


def make_song(
    request: SongRequest, style: Style, on_loop: Callable[[bytes], object] | None = None
) -> SongFiles:
    """In this process, without keeping anything. `on_loop` gets the loop before a song is rendered."""
    check(request, style)
    maker = SongMaker(OneBench())
    loop = maker.loop(request, style)
    if on_loop and request.length != "loop":
        on_loop(loop)
    return maker.song(request, style, loop)


def _write_stems(path: Path, stems) -> list[str]:
    names = []
    # Audio hardly shrinks. The fastest level still takes the silence out.
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as archive:
        for number, (name, audio) in enumerate(stems, start=1):
            archive.writestr(f"{number:02d}-{name}.wav", encode_wav(audio * STEM_GAIN))
            names.append(name)
    return names


def _sections(song: Song) -> list[dict]:
    seconds_per_bar = BAR * song.flat().seconds_per_tick
    return [
        {
            "name": part.name,
            "start_seconds": round(part.start_bar * seconds_per_bar, 3),
            "bars": part.section.bars,
        }
        for part in song.parts
    ]


def _named(content: bytes) -> dict:
    return {"sha256": hashlib.sha256(content).hexdigest()}


def sha256_of(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()
