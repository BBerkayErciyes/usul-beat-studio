"""From a request of the studio to its files. No broker and no storage here; the browser uses it too."""

import hashlib
import json
import zipfile
from dataclasses import dataclass
from pathlib import Path

from usul_worker.beat.arrange import LENGTHS, Song, compose
from usul_worker.beat.song import BAR
from usul_worker.beat.style import Style
from usul_worker.song_midi import write_midi
from usul_worker.song_render import render_hook_loop, render_loop_stems, render_song, render_stems
from usul_worker.wav import encode_wav

# Covers the notes and the sound of a song. A change of either is a new version.
SONG_VERSION = "song-v2"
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


@dataclass(frozen=True, slots=True)
class SongFiles:
    bpm: int
    key: str
    midi: bytes
    wav: bytes  # The song, or the loop.
    loop: bytes | None  # The loop next to a song.
    stems: Path | None  # A zip file.
    metadata: bytes  # beat.json.


class RequestError(ValueError):
    """The style cannot make what was asked for."""


def check(request: SongRequest, style: Style) -> None:
    low, high = style.tempo
    if request.length not in LENGTHS:
        raise RequestError(f"there is no length {request.length}")
    if request.bpm is not None and not low <= request.bpm <= high:
        raise RequestError(f"the tempo of this style is {low} to {high}")


def make_song(request: SongRequest, style: Style, stems_path: Path | None) -> SongFiles:
    """Without a path no stems are made, and beat.json names none."""
    check(request, style)
    chosen = {"bpm": request.bpm, "tonic": request.tonic}
    song = compose(style, request.seed, request.length, **chosen)
    loop_song = song if request.length == "loop" else compose(style, request.seed, "loop", **chosen)
    midi = write_midi(song.flat())
    loop = encode_wav(render_hook_loop(style, loop_song))
    if request.length == "loop":
        wav, loop = loop, None
    else:
        wav = encode_wav(render_song(style, song).mix)

    stems: list[str] = []
    if stems_path is not None:
        render = render_loop_stems if request.length == "loop" else render_stems
        stems = _write_stems(stems_path, render(style, song))

    key = KEYS[song.beat.tonic]
    metadata = {
        "format_version": 5,
        "model_version": request.model_version,
        "style": {"id": style.id, "name": style.name},
        "seed": request.seed,
        "bpm": song.beat.bpm,
        "key": key,
        "mode": style.mode,
        "length": request.length,
        "seconds": round(song.bars * BAR * song.flat().seconds_per_tick, 3),
        "groove": song.beat.groove,
        "sounds": dict(song.beat.sounds),
        "sections": _sections(song),
        "stems": stems,
        "midi": _named(midi),
        "wav": _named(wav),
        "loop": None if loop is None else _named(loop),
        "stems_zip": None if stems_path is None else {"sha256": sha256_of(stems_path)},
    }
    content = (json.dumps(metadata, indent=2) + "\n").encode()
    return SongFiles(song.beat.bpm, key, midi, wav, loop, stems_path, content)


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
