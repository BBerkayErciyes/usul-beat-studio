"""Reads a style file of the rap studio, see styles/ and docs/adr/0017."""

import json
from pathlib import Path

import jsonschema
import yaml

from usul_worker.beat.style import Style
from usul_worker.beat.style_data import parse_style
from usul_worker.config import REPO_ROOT

STYLES_DIR = REPO_ROOT / "styles"
# The styles that the studio offers, in the order of the list.
OFFERED = (
    "dark-atmos-draft",
    "dark-atmos-rich-draft",
    "hard-weight-draft",
    "drill-draft",
    "boom-bap-draft",
    "melodic-trap-draft",
    "memphis-phonk-draft",
)


def load_style(style_id: str, directory: Path = STYLES_DIR) -> Style:
    return parse_style(style_data(style_id, directory), style_id)


def style_data(style_id: str, directory: Path = STYLES_DIR) -> dict:
    """The checked content of a style file, with what it extends."""
    data = _read(style_id, directory)
    schema = json.loads((directory / "schema" / "style.v1.schema.json").read_text(encoding="utf-8"))
    jsonschema.validate(data, schema)
    return data


def _merged(base: dict, change: dict) -> dict:
    """Mappings are merged key by key, everything else is replaced."""
    result = dict(base)
    for key, value in change.items():
        both = isinstance(value, dict) and isinstance(result.get(key), dict)
        result[key] = _merged(result[key], value) if both else value
    return result


def _read(style_id: str, directory: Path) -> dict:
    """The file, on top of the one it extends. A variant keeps the random streams of its base."""
    data = yaml.safe_load((directory / f"{style_id}.yaml").read_text(encoding="utf-8"))
    # The keys 808 of sounds and patches are numbers in YAML.
    data = json.loads(json.dumps(data))
    base = data.pop("extends", None)
    if base is None:
        return data
    parent = _read(base, directory)
    return _merged(parent | {"streams": parent.get("streams", base)}, data)
