"""The kits and mix presets in sound/catalog.yaml, and how each kit is made."""

import json
import threading
from functools import cache
from pathlib import Path
from typing import Annotated, Any, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from usul_worker.beat.learned import DrumModel, drum_model
from usul_worker.beat.model import MixPreset, Shelf, Stroke, StrokePreset, Tail, Usul
from usul_worker.beat.trap import has_trap_layer
from usul_worker.config import REPO_ROOT
from usul_worker.kit import Kit, load_kit
from usul_worker.synth_kit import DEFAULT_KIT, METAL_KIT, ensure_synth_kit

CATALOG = REPO_ROOT / "sound" / "catalog.yaml"
RECORDED = REPO_ROOT / "worker" / "recorded"
MODELS = REPO_ROOT / "models"
_LOADING = threading.Lock()
SYNTHESIZED = {kit.name: kit for kit in (DEFAULT_KIT, METAL_KIT)}

Id = Annotated[str, Field(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=64)]


class CatalogError(ValueError):
    """The catalog file is not valid, or it has no entry with this id."""


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class KitEntry(_Strict):
    id: Id
    offered: bool
    presets: bool


class _Stroke(_Strict):
    gain_db: Annotated[float, Field(ge=-24, le=6)] = 0
    shelf: Shelf | None = None
    tail: Tail | None = None


class _Preset(_Strict):
    id: Id
    darbuka_semitones: Annotated[float, Field(ge=-6, le=6, multiple_of=0.5)]
    strokes: dict[Stroke, _Stroke]


class DrumModelEntry(_Strict):
    id: Id
    offered: bool
    styles: list[Literal["rock", "funk", "hiphop", "other"]]


class _File(_Strict):
    default_kit: Id
    default_preset: Id
    kits: list[KitEntry]
    presets: list[_Preset]
    drum_models: list[DrumModelEntry]


class Catalog:
    def __init__(self, path: Path = CATALOG) -> None:
        try:
            content = TypeAdapter(_File).validate_python(yaml.safe_load(path.read_text(encoding="utf-8")))
        except (OSError, yaml.YAMLError, ValidationError) as error:
            raise CatalogError(f"{path}: {error}") from error
        self.kits = {entry.id: entry for entry in content.kits}
        self.presets = {
            entry.id: MixPreset(
                entry.id,
                entry.darbuka_semitones,
                tuple(
                    (stroke, StrokePreset(values.gain_db, values.shelf, values.tail))
                    for stroke, values in entry.strokes.items()
                ),
            )
            for entry in content.presets
        }
        self.default_kit, self.default_preset = content.default_kit, content.default_preset
        self.drum_models = {entry.id: entry for entry in content.drum_models}
        if (
            len(self.kits) != len(content.kits)
            or len(self.presets) != len(content.presets)
            or len(self.drum_models) != len(content.drum_models)
        ):
            raise CatalogError(f"{path}: an id is used twice")
        if not (self.default_kit in self.kits and self.kits[self.default_kit].offered):
            raise CatalogError(f"{path}: the default kit is not offered")
        self.preset(self.default_preset)

    @property
    def offered(self) -> list[str]:
        return [entry.id for entry in self.kits.values() if entry.offered]

    def preset(self, preset_id: str) -> MixPreset:
        if preset_id not in self.presets:
            raise CatalogError(f"there is no mix preset {preset_id}")
        return self.presets[preset_id]

    def allows(self, usul: Usul, kit_id: str) -> bool:
        """Presets are for a darbuka next to trap drums."""
        return has_trap_layer(usul) and kit_id in self.kits and self.kits[kit_id].presets

    def preset_for(self, usul: Usul, kit_id: str) -> MixPreset | None:
        """What a new beat gets."""
        return self.preset(self.default_preset) if self.allows(usul, kit_id) else None


@cache
def catalog() -> Catalog:
    return Catalog()


def drum_model_content(model_id: str) -> dict[str, Any]:
    """The content of the file of a model."""
    if model_id not in catalog().drum_models:
        raise CatalogError(f"there is no drum model {model_id}")
    return json.loads((MODELS / f"{model_id}.json").read_text(encoding="utf-8"))


@cache
def service_drum_model(model_id: str) -> DrumModel:
    return drum_model(drum_model_content(model_id))


def service_kit(kit_id: str) -> Kit:
    """A recorded darbuka gets the trap drums of synth-basic, so these are the same in all kits."""
    with _LOADING:  # A second thread waits instead of building the same kit.
        return _load(kit_id)


@cache
def _load(kit_id: str) -> Kit:
    if kit_id not in catalog().kits:
        raise CatalogError(f"there is no kit {kit_id}")
    if kit_id in SYNTHESIZED:
        return load_kit(ensure_synth_kit(kit=SYNTHESIZED[kit_id]))
    return load_kit(RECORDED / kit_id).with_drums_of(_load(DEFAULT_KIT.name))
