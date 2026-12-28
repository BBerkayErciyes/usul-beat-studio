"""Loads a drum kit: a directory with kit.yaml and WAV files. The formats are described in worker/README.md.

A change of the arithmetic below changes the sound of kits that are in use, so it needs a new format.
"""

import hashlib
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Annotated, Literal

import numpy as np
import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from usul_worker.beat.model import Stroke
from usul_worker.filters import low_pass
from usul_worker.takes import in_turn, without_repeats
from usul_worker.wav import WavError, decode_wav

KIT_FILE = "kit.yaml"


class KitError(ValueError):
    """The kit directory is missing, incomplete or not valid."""


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class LayerSpec(_Strict):
    max_velocity: Annotated[int, Field(ge=1, le=127)]
    files: Annotated[list[str], Field(min_length=1)]
    # Format 2 only.
    gain_db: Annotated[float, Field(ge=-24, le=12)] = 0
    low_pass_hz: Annotated[float, Field(ge=20, le=20_000)] | None = None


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
    format_version: Literal[1, 2]
    name: Annotated[str, Field(min_length=1)]
    version: Annotated[str, Field(min_length=1)]
    source: Annotated[str, Field(min_length=1)]
    # Format 2 only: the frame of every take where the stroke begins.
    onset_frames: Annotated[int, Field(ge=0, le=4410)] = 0
    sounds: Annotated[dict[Stroke, SoundSpec], Field(min_length=1)]

    @model_validator(mode="after")
    def _format_1_has_no_new_fields(self) -> "KitSpec":
        layers = [layer for sound in self.sounds.values() for layer in sound.layers]
        used = {"onset_frames"} & self.model_fields_set
        used |= {"gain_db", "low_pass_hz"} & {name for layer in layers for name in layer.model_fields_set}
        if self.format_version == 1 and used:
            raise ValueError(f"format 1 has no {', '.join(sorted(used))}")
        return self


@dataclass(frozen=True, slots=True)
class Layer:
    max_velocity: int
    takes: tuple[np.ndarray, ...]
    # Which recording is behind each take. Layers can share one.
    recordings: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class Sound:
    gain_db: float
    pan: float
    layers: tuple[Layer, ...]
    onset_frames: int = 0

    def layer_for(self, velocity: int) -> int:
        return next(i for i, layer in enumerate(self.layers) if velocity <= layer.max_velocity)


@dataclass(frozen=True, slots=True)
class Kit:
    name: str
    version: str
    sha256: str
    sounds: dict[Stroke, Sound]
    format_version: int = 1

    def choose_takes(self, stroke: Stroke, velocities: list[int]) -> list[tuple[int, int]]:
        """Layer and take for all hits of a stroke, in the order of sounding."""
        sound = self.sounds[stroke]
        layers = [sound.layer_for(velocity) for velocity in velocities]
        if self.format_version == 1:
            return in_turn(layers, [len(layer.takes) for layer in sound.layers])
        return without_repeats(layers, [layer.recordings for layer in sound.layers])

    def with_drums_of(self, other: "Kit") -> "Kit":
        """This darbuka together with the trap drums of another kit."""
        digest = hashlib.sha256(bytes.fromhex(self.sha256) + bytes.fromhex(other.sha256))
        missing = {stroke: sound for stroke, sound in other.sounds.items() if stroke not in self.sounds}
        return replace(self, sha256=digest.hexdigest(), sounds=self.sounds | missing)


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
        numbers: dict[str, int] = {}
        layers = []
        for layer in sound.layers:
            takes = tuple(_load_take(directory, name, digest, spec, layer) for name in layer.files)
            recordings = tuple(numbers.setdefault(name, len(numbers)) for name in layer.files)
            layers.append(Layer(layer.max_velocity, takes, recordings))
        sounds[stroke] = Sound(sound.gain_db, sound.pan, tuple(layers), spec.onset_frames)
    return Kit(spec.name, spec.version, digest.hexdigest(), sounds, spec.format_version)


def _load_take(
    directory: Path, name: str, digest: "hashlib._Hash", spec: KitSpec, layer: LayerSpec
) -> np.ndarray:
    """One take as stereo.

    Format 1 brings every recording to a peak of 1. The files of format 2 have matching levels already.
    """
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
    if spec.format_version == 1:
        return np.broadcast_to(samples / peak, (len(samples), 2))
    if len(samples) <= spec.onset_frames:
        raise KitError(f"kit file {name} ends before its onset")
    take = np.broadcast_to(samples, (len(samples), 2))
    if layer.low_pass_hz:
        take = low_pass(take, layer.low_pass_hz)
    if layer.gain_db:
        take = np.broadcast_to(take[:, : samples.shape[1]] * 10 ** (layer.gain_db / 20), (len(samples), 2))
    if np.abs(take).max() > 1:
        raise KitError(f"kit file {name} is too loud with its gain")
    return take
