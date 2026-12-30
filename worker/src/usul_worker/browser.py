"""The generator of the static demo and the engine of the editor: this package in the browser, with Pyodide.

It is the worker's own code, so a seed gives the same song in the browser and in the full system. It needs
numpy and mido. YAML and the style schema are not needed: the styles are checked when the demo is built.
"""

import json
from collections.abc import Callable
from pathlib import Path

from usul_worker.beat.choice import AUTO
from usul_worker.beat.style_data import parse_style
from usul_worker.editor import Editor
from usul_worker.engine import sounds
from usul_worker.song_job import KEYS, SONG_VERSION, SongRequest, edited_from, make_song


class Generator:
    def __init__(self, data: str, sound_directory: str | None = None) -> None:
        """`data` is what tools/build_demo_assets.py has written: the checked styles."""
        self._styles = {
            style_id: parse_style(values, style_id) for style_id, values in json.loads(data)["styles"].items()
        }
        if sound_directory is not None:
            sounds.SOUNDS = Path(sound_directory)

    def make(
        self, message: str, on_loop: Callable[[bytes], object] | None = None
    ) -> tuple[bytes, bytes, bytes | None, str, int, str]:
        """MIDI, WAV, the loop next to a song, beat.json, and the tempo and key that were used.

        `on_loop` gets the loop of a song much earlier.
        """
        payload = json.loads(message)["payload"]
        style = self._styles.get(payload["styleId"])
        if style is None or payload["modelVersion"] != SONG_VERSION:
            raise ValueError(f"cannot make {payload['styleId']} with {payload['modelVersion']}")
        request = SongRequest(
            job_id=json.loads(message)["jobId"],
            style_id=style.id,
            bpm=payload["bpm"],
            tonic=None if payload["key"] is None else KEYS.index(payload["key"]),
            length=payload["length"],
            seed=payload["seed"],
            model_version=payload["modelVersion"],
            layers={layer: sound for layer, sound in payload["layers"].items() if sound != AUTO},
            edited=edited_from(payload),
        )
        files = make_song(request, style, on_loop)
        return files.midi, files.wav, files.loop, files.metadata.decode(), files.bpm, files.key

    def edit(self, payload: str) -> Editor:
        """Opens a finished song. `payload` has its tempo and key, and its notes when it was edited before."""
        values = json.loads(payload)
        return Editor(self._styles[values["styleId"]], values)
