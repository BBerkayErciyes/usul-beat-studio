"""Checks data/manifest.yaml against the data licensing policy (docs/adr/0006)."""

import argparse
import hashlib
import re
import sys
from pathlib import Path
from typing import Any

import yaml

from usul_ml.config import MANIFEST_PATH

FIELDS = ("name", "url", "license", "commercial_use", "attribution", "checksum", "notes")
OPTIONAL_FIELDS = ("files",)  # For a source of many files: path to checksum.
CHECKSUM = re.compile(r"sha256:[0-9a-f]{64}")
NON_COMMERCIAL = re.compile(r"(?<![a-z])nc(?![a-z])|non[\s-]?commercial", re.IGNORECASE)
NO_LICENSE = {"unknown", "none", "n/a", "tbd", "todo", "?"}


def _check_source(source: Any) -> list[str]:
    if not isinstance(source, dict):
        return ["must be a mapping"]

    problems = [f"unknown field '{field}'" for field in source if field not in FIELDS + OPTIONAL_FIELDS]
    for field in FIELDS:
        if field == "commercial_use":
            continue
        value = source.get(field)
        if not isinstance(value, str) or not value.strip():
            problems.append(f"{field} is missing or empty")

    # Only the YAML boolean counts. A missing value, "yes" in quotes or 1 is not a clear statement.
    if source.get("commercial_use") is not True:
        problems.append("commercial_use must be true")

    license_name = source.get("license")
    if isinstance(license_name, str) and license_name.strip():
        if license_name.strip().lower() in NO_LICENSE:
            problems.append(f"license '{license_name}' does not name a license")
        elif NON_COMMERCIAL.search(license_name):
            problems.append(f"license '{license_name}' is NonCommercial")

    url = source.get("url")
    if isinstance(url, str) and url.strip() and not url.startswith("https://"):
        problems.append("url must start with https://")

    checksum = source.get("checksum")
    if isinstance(checksum, str) and checksum.strip() and not CHECKSUM.fullmatch(checksum):
        problems.append("checksum must be sha256:<64 lowercase hex digits>")
    elif "files" in source:
        problems += _check_files(source["files"], checksum)
    return problems


def _check_files(files: Any, checksum: Any) -> list[str]:
    if not isinstance(files, dict) or not files:
        return ["files must map a path to a checksum"]
    wrong = [path for path, value in files.items() if not CHECKSUM.fullmatch(str(value))]
    if wrong:
        return [f"files: {path} needs sha256:<64 lowercase hex digits>" for path in wrong]
    # The format of sha256sum, sorted by path.
    text = "".join(f"{files[path].removeprefix('sha256:')}  {path}\n" for path in sorted(files))
    if checksum != "sha256:" + hashlib.sha256(text.encode()).hexdigest():
        return ["checksum does not fit the list of files"]
    return []


def check_manifest(manifest: Any) -> list[str]:
    """Return every problem found. An empty list means the manifest follows the policy."""
    if not isinstance(manifest, dict) or set(manifest) != {"sources"}:
        return ["the manifest must have exactly one top-level key: sources"]
    sources = manifest["sources"]
    if not isinstance(sources, list) or not sources:
        return ["sources must be a non-empty list"]

    problems = []
    names = set()
    for index, source in enumerate(sources):
        name = source.get("name") if isinstance(source, dict) else None
        label = name if isinstance(name, str) and name.strip() else f"sources[{index}]"
        problems += [f"{label}: {problem}" for problem in _check_source(source)]
        if label in names:
            problems.append(f"{label}: name is used twice")
        names.add(label)
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check the data manifest against the licensing policy.")
    parser.add_argument("path", nargs="?", type=Path, default=MANIFEST_PATH)
    path = parser.parse_args(argv).path

    try:
        manifest = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as error:
        print(f"Cannot read {path}: {error}", file=sys.stderr)
        return 1

    problems = check_manifest(manifest)
    for problem in problems:
        print(f"FAIL {problem}", file=sys.stderr)
    if problems:
        return 1
    print(f"OK {len(manifest['sources'])} source(s) in {path.name}")
    return 0
