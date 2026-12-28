"""The generator for the static demo, which runs this package in the browser with Pyodide.

It reads the same requests as the worker and gives the same MIDI and beat.json. TypeScript renders the audio,
so nothing here may need numpy, YAML or a network. A test checks the imports.
"""

import json
from typing import Any

from usul_worker.beat.learned import DrumModel, drum_model
from usul_worker.beat.model import GENERATOR_VERSION, LearnedDrums, ParameterError
from usul_worker.beat.request import beat_of, request_of
from usul_worker.beat.template import usul_of
from usul_worker.description import KitName, beat_file, read_preset
from usul_worker.midi import write_midi

NO_WAV_YET = "0" * 64


class Generator:
    def __init__(self, data: str) -> None:
        """`data` is what demo_assets.py has written: templates, mix presets and drum models."""
        content: dict[str, Any] = json.loads(data)
        self._usuls = {usul_id: usul_of(usul_id, values) for usul_id, values in content["templates"].items()}
        self._presets = {values["id"]: read_preset(values) for values in content["presets"]}
        self._model_files: dict[str, Any] = content["drumModels"]
        self._models: dict[str, DrumModel] = {}

    def make(self, message: str, kit: str) -> tuple[bytes, str]:
        """The MIDI file and beat.json. The page replaces NO_WAV_YET when it has rendered the audio."""
        content = json.loads(message)
        request = request_of(content, is_edit="events" in content["payload"])
        if request.model_version != GENERATOR_VERSION or request.usul_id not in self._usuls:
            raise ParameterError(f"cannot make {request.usul_id} with {request.model_version}")
        preset = self._presets[request.mix_preset] if request.mix_preset else None
        beat = beat_of(request, self._usuls[request.usul_id], preset, self._drum_models(request.drums))
        midi = write_midi(beat)
        return midi, beat_file(beat, KitName(**json.loads(kit)), midi, NO_WAV_YET)

    def _drum_models(self, drums: LearnedDrums | None) -> dict[str, DrumModel]:
        """Read on first use, so a visitor who never chooses them does not pay for it."""
        if drums is None or drums.model not in self._model_files:
            return {}
        if drums.model not in self._models:
            self._models[drums.model] = drum_model(self._model_files[drums.model])
        return {drums.model: self._models[drums.model]}
