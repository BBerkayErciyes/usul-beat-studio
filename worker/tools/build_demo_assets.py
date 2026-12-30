"""Writes what the static demo needs from Python: the generator, its sounds and the styles.

    uv run python tools/build_demo_assets.py DIRECTORY

`web/scripts/demo-assets.mjs` calls it. The zip file has no timestamps, so equal sources give equal bytes.
"""

import json
import sys
import zipfile
from importlib.metadata import files
from pathlib import Path
from typing import Any

import usul_worker
from usul_worker.beat.choice import CHOICES
from usul_worker.engine.sounds import SOUNDS
from usul_worker.song_job import SONG_VERSION
from usul_worker.sound_pack import packed
from usul_worker.style_file import OFFERED, load_style, style_data

PACKAGE = Path(usul_worker.__file__).parent
# What usul_worker.browser imports. A test runs the archive without anything else.
MODULES = [
    "__init__.py",
    "browser.py",
    "crew.py",
    "editor.py",
    "beat",
    "engine",
    "filters.py",
    "loudness.py",
    "pieces.py",
    "pitch.py",
    "playback.py",
    "song_job.py",
    "song_midi.py",
    "song_render.py",
    "sound_pack.py",
    "wav.py",
]
# numpy comes with Pyodide, see web/scripts/demo-assets.mjs.
LIBRARIES = ["mido", "packaging"]
# In the folder of the sounds, but no instrument plays them. A test checks this.
UNUSED = ("glitch-1", "glitch-2", "glitch-3")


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
        # Every bit of the sounds stays, see sound_pack.py: the demo never gets a lower quality.
        for file in sorted(SOUNDS.iterdir()):
            if file.stem in UNUSED:
                continue
            is_sound = file.suffix == ".wav"
            name = f"{file.stem}.packed" if is_sound else file.name
            _add(archive, f"sounds/{name}", packed(file.read_bytes()) if is_sound else file.read_bytes())
        _add(archive, "generator.json", json.dumps(generator_data()).encode())


def _add(archive: zipfile.ZipFile, name: str, content: bytes) -> None:
    entry = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
    entry.compress_type = zipfile.ZIP_DEFLATED
    archive.writestr(entry, content, compresslevel=9)


def generator_data() -> dict[str, Any]:
    """The input of usul_worker.browser.Generator."""
    return {"styles": {style_id: style_data(style_id) for style_id in OFFERED}}


def page_data() -> dict[str, Any]:
    """What the page asks the backend for in the full system, in the same form and order."""
    styles = [load_style(style_id) for style_id in sorted(OFFERED)]
    return {
        "modelVersion": SONG_VERSION,
        "styles": [
            {
                "id": style.id,
                "name": style.name,
                "tempo": {"min": style.tempo[0], "max": style.tempo[1]},
                "mode": style.mode,
                "layers": [{"id": layer, "sounds": list(style.choices.get(layer, ()))} for layer in CHOICES],
            }
            for style in styles
        ],
        "licenses": _licenses(),
    }


def _licenses() -> dict[str, str]:
    """License texts of the libraries and sounds inside core.zip."""
    texts = {
        f"{library}, {file.name}": file.read_text(encoding="utf-8")
        for library in LIBRARIES
        for file in files(library) or []
        if file.name.startswith("LICENSE")
    }
    for name in ("LICENSE.txt", "SONIC-PI-README.md"):
        texts[f"sounds, {name}"] = (SOUNDS / name).read_text(encoding="utf-8")
    return texts


def main(directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    write_core(directory / "core.zip")
    (directory / "demo.json").write_text(
        json.dumps(page_data(), ensure_ascii=False), encoding="utf-8", newline="\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
