"""The generator of the static demo and the engine of the editor: this package in the browser, with Pyodide.

It is the worker's own code, so a seed gives the same song in the browser and in the full system. It needs
numpy and mido. YAML and the style schema are not needed: the styles are checked when the demo is built.
"""

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

from usul_worker.beat.choice import AUTO
from usul_worker.beat.style import Style
from usul_worker.beat.style_data import parse_style
from usul_worker.crew import Crew, Needed, help_with
from usul_worker.editor import Editor
from usul_worker.engine import sounds
from usul_worker.playback import Playback
from usul_worker.song_job import KEYS, SONG_VERSION, SongFiles, SongMaker, SongRequest, check, edited_from
from usul_worker.sound_pack import unpacked

Made = tuple[bytes, bytes, bytes | None, str, int, str]


class Generator:
    def __init__(self, data: str, sound_directory: str | None = None) -> None:
        """`data` is what tools/build_demo_assets.py has written: the checked styles."""
        self._styles = {
            style_id: parse_style(values, style_id) for style_id, values in json.loads(data)["styles"].items()
        }
        self._crew = Crew()
        if sound_directory is not None:
            sounds.SOUNDS = unpack_sounds(Path(sound_directory))

    def start(self, message: str, on_loop: Callable[[bytes, int, str], object] | None = None) -> "Making":
        """`on_loop` gets the loop of a song much earlier, with its tempo and key."""
        body = json.loads(message)
        payload = body["payload"]
        style = self._styles.get(payload["styleId"])
        if style is None or payload["modelVersion"] != SONG_VERSION:
            raise ValueError(f"cannot make {payload['styleId']} with {payload['modelVersion']}")
        request = SongRequest(
            job_id=body["jobId"],
            style_id=style.id,
            bpm=payload["bpm"],
            tonic=None if payload["key"] is None else KEYS.index(payload["key"]),
            length=payload["length"],
            seed=payload["seed"],
            model_version=payload["modelVersion"],
            layers={layer: sound for layer, sound in payload["layers"].items() if sound != AUTO},
            edited=edited_from(payload),
        )
        check(request, style)
        self._crew.end()  # A song that has failed can have left something.
        return Making(request, style, self._crew, on_loop)

    def make(self, message: str, on_loop: Callable[[bytes, int, str], object] | None = None) -> Made:
        """Everything at once, without helpers."""
        making = self.start(message, on_loop)
        making.step(False)
        return making.made()

    def edit(self, payload: str) -> Editor:
        """Opens a finished song. `payload` has its tempo and key, and its notes when it was edited before."""
        values = json.loads(payload)
        return Editor(self._styles[values["styleId"]], values)

    def play(self, payload: str) -> Playback:
        """Like edit(), for a page that adds the notes up itself."""
        values = json.loads(payload)
        return Playback(self._styles[values["styleId"]], values)


def unpack_sounds(directory: Path) -> Path:
    for file in directory.glob("*.packed"):
        file.with_suffix(".wav").write_bytes(unpacked(file.read_bytes()))
        file.unlink()
    return directory


def helper(sound_directory: str) -> Callable[[bytes], bytes]:
    """What a worker does that only helps."""
    sounds.SOUNDS = unpack_sounds(Path(sound_directory))
    return help_with


class Making:
    """A song that is being made, with pauses in which helpers work. See crew.py."""

    def __init__(self, request: SongRequest, style: Style, crew: Crew, on_loop: Callable | None) -> None:
        self._request, self._style, self._crew, self._on_loop = request, style, crew, on_loop
        self._maker = SongMaker(crew)
        self._loop: bytes | None = None
        self._files: SongFiles | None = None

    def step(self, has_helpers: bool) -> int:
        """Goes on. Returns how many tasks have to be done before the next step, 0 when the song is ready."""
        self._crew.has_helpers = has_helpers
        try:
            if self._loop is None:
                self._loop = self._attempt(self._maker.loop)
                if self._on_loop and self._request.length != "loop":
                    self._on_loop(self._loop, *self._maker.tempo_and_key(self._request, self._style))
            self._files = self._attempt(self._maker.song, self._loop)
        except Needed:
            return self._crew.asked
        except Exception:
            self._crew.end()
            raise
        return 0

    def _attempt(self, make: Callable, *more: bytes) -> Any:
        self._crew.begin()
        result = make(self._request, self._style, *more)
        self._crew.end()
        return result

    def task(self, number: int) -> bytes:
        return self._crew.task(number)

    def answer(self, number: int, result: bytes) -> None:
        self._crew.answer(number, result)

    def do(self, number: int) -> None:
        self._crew.do(number)

    def made(self) -> Made:
        """MIDI, WAV, the loop next to a song, beat.json, and the tempo and key that were used."""
        files = self._files
        assert files is not None
        return files.midi, files.wav, files.loop, files.metadata.decode(), files.bpm, files.key
