"""Writes what the static demo needs from Python: the generator, the templates, the kits and ready examples.

    uv run python tools/build_demo_assets.py DIRECTORY

`web/scripts/demo-assets.mjs` calls it. The zip file has no timestamps, so equal sources give equal bytes.
"""

import base64
import json
import sys
import zipfile
from importlib.metadata import files
from pathlib import Path
from typing import Any

import usul_worker
from usul_worker.beat.model import GENERATOR_VERSION, MixPreset, Tempo, TempoUnit
from usul_worker.beat.request import JobRequest, beat_of
from usul_worker.beat.trap import has_trap_layer
from usul_worker.catalog import catalog, drum_model_content, service_kit
from usul_worker.description import describe_preset
from usul_worker.export import encode_beat
from usul_worker.kit_bundle import bundle
from usul_worker.sampler import Sampler
from usul_worker.usul_template import USUL_DIR, load_template, load_usul, playable_usuls

PACKAGE = Path(usul_worker.__file__).parent
# What usul_worker.browser imports. A test compares this list with the real imports.
MODULES = ["__init__.py", "browser.py", "description.py", "midi.py", "beat"]
LIBRARIES = ["mido", "packaging"]
# The ids are fixed, so that a link to an example stays valid.
EXAMPLES = [
    ("00000000-0000-4000-8000-000000000001", "roman-9-8-2223", 110, 42, "darbuka-deep"),
    ("00000000-0000-4000-8000-000000000002", "darbuka-4-4-maqsum", 95, 7, "darbuka-deep"),
    ("00000000-0000-4000-8000-000000000003", "roman-9-8-2223", 132, 5, "darbuka-dry"),
]


def write_core(path: Path) -> None:
    sources: dict[str, Path] = {}
    for name in MODULES:
        found = PACKAGE / name
        for file in sorted(found.rglob("*.py")) if found.is_dir() else [found]:
            sources[f"usul_worker/{file.relative_to(PACKAGE).as_posix()}"] = file
    for library in LIBRARIES:
        for file in files(library) or []:
            if file.suffix == ".py" or file.name.startswith(("METADATA", "LICENSE")):
                sources[file.as_posix()] = Path(str(file.locate()))
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, file in sorted(sources.items()):
            _add(archive, name, file.read_bytes().replace(b"\r\n", b"\n"))
        _add(archive, "generator.json", json.dumps(generator_data()).encode())


def _add(archive: zipfile.ZipFile, name: str, content: bytes) -> None:
    entry = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
    entry.compress_type = zipfile.ZIP_DEFLATED
    archive.writestr(entry, content)


def generator_data() -> dict[str, Any]:
    """The input of usul_worker.browser.Generator."""
    return {
        "templates": {
            each: load_template(USUL_DIR / "templates" / f"{each}.yaml") for each in playable_usuls()
        },
        "presets": [describe_preset(preset) for preset in catalog().presets.values()],
        "drumModels": {
            model_id: drum_model_content(model_id)
            for model_id, entry in catalog().drum_models.items()
            if entry.offered
        },
    }


def page_data() -> dict[str, Any]:
    """What the page asks the backend for in the full system, in the same form."""
    known = catalog()
    kits = {kit_id: service_kit(kit_id) for kit_id in known.offered}
    return {
        "modelVersion": GENERATOR_VERSION,
        "usuls": [_usul_view(each) for each in playable_usuls()],
        "trapUsuls": [each for each in playable_usuls() if has_trap_layer(load_usul(each))],
        "drumModel": _drum_model(),
        "kits": {
            "defaultKit": known.default_kit,
            "defaultPreset": _preset_view(known.preset(known.default_preset)),
            "kits": [
                {"id": kit_id, "offered": True, "presets": known.kits[kit_id].presets, "sha256": kit.sha256}
                for kit_id, kit in kits.items()
            ],
        },
        "kitNames": {
            kit_id: {"name": kit.name, "version": kit.version, "sha256": kit.sha256}
            for kit_id, kit in kits.items()
        },
        "examples": [_example(*values) for values in EXAMPLES],
        "licenses": _licenses(),
    }


def _licenses() -> dict[str, str]:
    """License texts of the libraries inside core.zip."""
    return {
        f"{library}, {file.name}": file.read_text(encoding="utf-8")
        for library in LIBRARIES
        for file in files(library) or []
        if file.name.startswith("LICENSE")
    }


def _usul_view(usul_id: str) -> dict[str, Any]:
    usul = load_usul(usul_id)
    return {
        "id": usul.id,
        "name": usul.name,
        "version": usul.version,
        "meter": f"{usul.meter[0]}/{usul.meter[1]}",
        "grouping": list(usul.grouping),
        "tempo": {
            "unit": usul.min_tempo.unit.value,
            "min": usul.min_tempo.bpm,
            "max": usul.max_tempo.bpm,
        },
        "verifiedByMusician": usul.verified_by_musician,
        "drumStyles": _drum_model()["styles"] if has_trap_layer(usul) else [],
    }


def _drum_model() -> dict[str, Any]:
    """The model of new beats with learned drums."""
    entry = next(entry for entry in catalog().drum_models.values() if entry.offered)
    return {"id": entry.id, "styles": entry.styles}


def _preset_view(preset: MixPreset) -> dict[str, Any]:
    values = describe_preset(preset)
    return {
        "id": values["id"],
        "darbukaSemitones": values["darbuka_semitones"],
        "strokes": [
            {
                "stroke": each["stroke"],
                "gainDb": each["gain_db"],
                "shelf": each["shelf"] and {"hz": each["shelf"]["hz"], "gainDb": each["shelf"]["gain_db"]},
                "tail": each["tail"]
                and {"holdMs": each["tail"]["hold_ms"], "decayMs": each["tail"]["decay_ms"]},
            }
            for each in values["strokes"]
        ],
    }


def _example(job_id: str, usul_id: str, bpm: int, seed: int, kit_id: str) -> dict[str, Any]:
    """Made by the worker's own code while the demo is built. The page renders the audio."""
    usul = load_usul(usul_id)
    preset = catalog().preset_for(usul, kit_id)
    request = JobRequest(
        job_id=job_id,
        usul_id=usul_id,
        tempo=Tempo(bpm, TempoUnit.QUARTER),
        seed=seed,
        density=0.5,
        variation=0.4,
        groove=0.5,
        model_version=GENERATOR_VERSION,
        kit=kit_id,
        mix_preset=preset.id if preset else None,
    )
    encoded = encode_beat(beat_of(request, usul, preset), Sampler(service_kit(kit_id)))
    return {
        "id": job_id,
        "midi": base64.b64encode(encoded.midi).decode(),
        "file": encoded.metadata.decode(),
    }


def main(directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    write_core(directory / "core.zip")
    data = page_data()
    (directory / "demo.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8", newline="\n")
    for entry in data["kits"]["kits"]:
        files_of_kit = bundle(service_kit(entry["id"]))
        folder = directory / "kits" / entry["sha256"]
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "kit.json").write_bytes(files_of_kit.description)
        (folder / "kit.wav").write_bytes(files_of_kit.wav)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
