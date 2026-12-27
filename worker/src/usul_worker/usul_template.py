"""Loading and validation of usul templates."""

import json
from pathlib import Path
from typing import Any

import yaml
from jsonschema import Draft202012Validator


class UsulTemplateError(ValueError):
    """The template file breaks the format."""


def validate_template(template: Any, schema: dict[str, Any]) -> list[str]:
    """Return every problem found. An empty list means the template is valid."""
    problems = [
        f"{error.json_path}: {error.message}" for error in Draft202012Validator(schema).iter_errors(template)
    ]
    if problems:
        return problems

    beats = int(template["meter"].split("/")[0])
    steps = template["steps"]
    if sum(template["grouping"]) != beats:
        problems.append(f"grouping {template['grouping']} does not add up to {beats}")
    if steps % beats != 0:
        problems.append(f"steps {steps} is not a multiple of {beats}")

    seen = set()
    for entry in template["strokes"]:
        key = (entry["step"], entry["stroke"])
        if entry["step"] >= steps:
            problems.append(f"stroke step {entry['step']} is outside the bar, which has {steps} steps")
        if key in seen:
            problems.append(f"stroke {entry['stroke']} is listed twice on step {entry['step']}")
        seen.add(key)
    return problems


def load_template(path: Path, schema_path: Path) -> dict[str, Any]:
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    template = yaml.safe_load(path.read_text(encoding="utf-8"))
    problems = validate_template(template, schema)
    if problems:
        raise UsulTemplateError(f"{path.name}: " + "; ".join(problems))
    return template
