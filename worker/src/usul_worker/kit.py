"""Loads a drum kit: a directory with kit.yaml and WAV files. The format is described in worker/README.md."""

import hashlib
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Literal

import numpy as np
import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from usul_worker.beat.model import Stroke
from usul_worker.wav import WavError, decode_wav

KIT_FILE = "kit.yaml"


class KitError(ValueError):
    """The kit directory is missing, incomplete or not valid."""


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class LayerSpec(_Strict):
    max_velocity: Annotated[int, Field(ge=1, le=127)]
    files: Annotated[list[str], Field(min_length=1)]


class SoundSpec(_Strict):
    gain_db: Annotated[float, Field(ge=-60, le=12)] = 0
    pan: Annotated[float, Field(ge=-1, le=1)] = 0
    layers: Annotated[list[LayerSpec], Field(min_length=1)]

    @model_validator(mode="after")
    def _layers_cover_all_velocities(self) -> "SoundSpec":
        limits = [layer.max_velocity for layer in self.layers]
        if limits != sorted(set(limits)) or limits[-1] != 127:
            raise ValueError("max_velocity must rise from layer to layer and end at 127")
        return self


class KitSpec(_Strict):
    format_version: Literal[1]
    name: Annotated[str, Field(min_length=1)]
    version: Annotated[str, Field(min_length=1)]
    source: Annotated[str, Field(min_length=1)]
    sounds: Annotated[dict[Stroke, SoundSpec], Field(min_length=1)]


@dataclass(frozen=True, slots=True)
class Layer:
    max_velocity: int
    takes: tuple[np.ndarray, ...]


@dataclass(frozen=True, slots=True)
class Sound:
    gain_db: float
    pan: float
    layers: tuple[Layer, ...]

    def layer_for(self, velocity: int) -> int:
        return next(i for i, layer in enumerate(self.layers) if velocity <= layer.max_velocity)


@dataclass(frozen=True, slots=True)
class Kit:
    name: str
    version: str
    sha256: str
    sounds: dict[Stroke, Sound]


def load_kit(directory: Path) -> Kit:
    path = directory / KIT_FILE
    if not path.is_file():
        raise KitError(f"no {KIT_FILE} in {directory}")
    description = path.read_bytes()
    try:
        spec = KitSpec.model_validate(yaml.safe_load(description))
    except (yaml.YAMLError, ValidationError) as error:
        raise KitError(f"{path}: {error}") from error

    digest = hashlib.sha256(description)
    sounds = {}
    for stroke, sound in spec.sounds.items():
        layers = []
        for layer in sound.layers:
            takes = tuple(_load_take(directory, name, digest) for name in layer.files)
            layers.append(Layer(layer.max_velocity, takes))
        sounds[stroke] = Sound(sound.gain_db, sound.pan, tuple(layers))
    return Kit(spec.name, spec.version, digest.hexdigest(), sounds)


def _load_take(directory: Path, name: str, digest: "hashlib._Hash") -> np.ndarray:
    """One recording as stereo with a peak of 1, so recordings do not need matching levels."""
    root = directory.resolve()
    path = (root / name).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise KitError(f"kit file {name} is not in {directory}")
    data = path.read_bytes()
    digest.update(name.encode() + b"\0" + data)
    try:
        samples = decode_wav(data)
    except WavError as error:
        raise KitError(f"kit file {name}: {error}") from error

    if samples.shape[1] > 2:
        raise KitError(f"kit file {name} has {samples.shape[1]} channels, use mono or stereo")
    peak = np.abs(samples).max(initial=0)
    if peak < 0.001:
        raise KitError(f"kit file {name} is silent")
    return np.broadcast_to(samples / peak, (len(samples), 2))
