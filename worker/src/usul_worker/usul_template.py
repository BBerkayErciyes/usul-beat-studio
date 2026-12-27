"""Loading and validation of usul templates. Format 1 only describes a bar. Format 2 can be played."""

import json
import re
from pathlib import Path
from typing import Any

import yaml
from jsonschema import Draft202012Validator

from usul_worker.beat.model import PPQ, Anchor, OptionalStroke, Stroke, Tempo, TempoUnit, Usul
from usul_worker.config import REPO_ROOT

USUL_DIR = REPO_ROOT / "usul"
TEMPLATE_ID = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")


class UsulTemplateError(ValueError):
    """The template file is missing, breaks the format, or cannot be played."""


def schema_path_for(template: Any) -> Path:
    version = 2 if isinstance(template, dict) and "format_version" in template else 1
    return USUL_DIR / "schema" / f"usul-template.v{version}.schema.json"


def validate_template(template: Any, schema: dict[str, Any]) -> list[str]:
    """Return every problem found. An empty list means the template is valid."""
    problems = [
        f"{error.json_path}: {error.message}" for error in Draft202012Validator(schema).iter_errors(template)
    ]
    if problems:
        return problems

    beats, note_value = _meter(template)
    steps = template["steps"]
    if sum(template["grouping"]) != beats:
        problems.append(f"grouping {template['grouping']} does not add up to {beats}")
    if steps % beats != 0:
        problems.append(f"steps {steps} is not a multiple of {beats}")

    playable = "format_version" in template
    entries = template["anchors"] + template["optional"] if playable else template["strokes"]
    seen = set()
    for entry in entries:
        # A playable bar has one stroke per step. Format 1 allows different strokes on one step.
        key = entry["step"] if playable else (entry["step"], entry["stroke"])
        if entry["step"] >= steps:
            problems.append(f"stroke step {entry['step']} is outside the bar, which has {steps} steps")
        if key in seen:
            problems.append(f"stroke {entry['stroke']} is listed twice on step {entry['step']}")
        seen.add(key)

    if playable and not problems:
        problems += _playable_problems(template, beats, note_value)
    return problems


def _playable_problems(template: dict[str, Any], beats: int, note_value: int) -> list[str]:
    problems = []
    steps = template["steps"]
    if (beats * PPQ * 4 // note_value) % (steps * 2) != 0:
        problems.append(f"steps {steps} does not give an even number of ticks per step")

    if template["tempo"]["min"] > template["tempo"]["max"]:
        problems.append("tempo min is higher than tempo max")

    anchor_steps = {anchor["step"] for anchor in template["anchors"]}
    start = 0
    for group in template["grouping"]:
        if start * steps // beats not in anchor_steps:
            problems.append(f"the group that starts on beat {start + 1} has no anchor")
        start += group

    free = {}
    for name, zone in template["fills"].items():
        if not zone["from"] < zone["to"] <= steps:
            problems.append(f"fill zone {name} is empty or outside the bar")
        free[name] = len([step for step in range(zone["from"], zone["to"]) if step not in anchor_steps])
    # The generator may drop a quarter of the big fill and split one step of the short one.
    if not problems and (free["short"] < 1 or free["big"] - free["big"] // 4 <= free["short"] + 1):
        problems.append(
            f"the big fill has too few free steps: {free['big']}, the short one has {free['short']}"
        )
    return problems


def _meter(template: dict[str, Any]) -> tuple[int, int]:
    beats, note_value = template["meter"].split("/")
    return int(beats), int(note_value)


def load_template(path: Path, schema_path: Path | None = None) -> dict[str, Any]:
    """Read and validate a template file. Without a schema path the format decides."""
    try:
        template = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as error:
        raise UsulTemplateError(f"{path.name}: {error}") from error
    schema = json.loads((schema_path or schema_path_for(template)).read_text(encoding="utf-8"))
    problems = validate_template(template, schema)
    if problems:
        raise UsulTemplateError(f"{path.name}: " + "; ".join(problems))
    return template


def load_usul(usul_id: str, directory: Path = USUL_DIR / "templates") -> Usul:
    """Load a playable template by its id."""
    path = directory / f"{usul_id}.yaml"
    if not TEMPLATE_ID.fullmatch(usul_id) or not path.is_file():
        known = ", ".join(playable_usuls(directory))
        raise UsulTemplateError(f"unknown usul '{usul_id}'. Available: {known}")
    template = load_template(path)
    if "format_version" not in template:
        raise UsulTemplateError(f"{path.name}: format 1 templates have no anchors and cannot be played")
    return _to_usul(usul_id, template)


def playable_usuls(directory: Path = USUL_DIR / "templates") -> list[str]:
    paths = sorted(directory.glob("*.yaml"))
    return [path.stem for path in paths if "format_version" in load_template(path)]


def _to_usul(usul_id: str, template: dict[str, Any]) -> Usul:
    unit = TempoUnit(template["tempo"]["unit"])
    fills = template["fills"]
    return Usul(
        id=usul_id,
        name=template["name"],
        version=template["version"],
        verified_by_musician=template["verified_by_musician"],
        meter=_meter(template),
        grouping=tuple(template["grouping"]),
        steps=template["steps"],
        min_tempo=Tempo(template["tempo"]["min"], unit),
        max_tempo=Tempo(template["tempo"]["max"], unit),
        anchors=tuple(
            Anchor(entry["step"], Stroke(entry["stroke"]), entry.get("accent", False))
            for entry in sorted(template["anchors"], key=lambda entry: entry["step"])
        ),
        optional=tuple(
            OptionalStroke(entry["step"], Stroke(entry["stroke"]), float(entry["density"]))
            for entry in sorted(template["optional"], key=lambda entry: entry["step"])
        ),
        short_fill=range(fills["short"]["from"], fills["short"]["to"]),
        big_fill=range(fills["big"]["from"], fills["big"]["to"]),
    )
