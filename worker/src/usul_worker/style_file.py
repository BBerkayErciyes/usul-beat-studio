"""Reads a style file of the rap studio, see styles/ and docs/adr/0017."""

import json
from pathlib import Path

import jsonschema
import yaml

from usul_worker.beat.style import Bass, Drums, Roll, Style
from usul_worker.config import REPO_ROOT

STYLES_DIR = REPO_ROOT / "styles"


def load_style(style_id: str, directory: Path = STYLES_DIR) -> Style:
    data = yaml.safe_load((directory / f"{style_id}.yaml").read_text(encoding="utf-8"))
    # The keys 808 of sounds and patches are numbers in YAML.
    data = json.loads(json.dumps(data))
    schema = json.loads((directory / "schema" / "style.v1.schema.json").read_text(encoding="utf-8"))
    jsonschema.validate(data, schema)
    return parse_style(data, style_id)


def parse_style(data: dict, style_id: str) -> Style:
    """From a validated file. Checks what a schema cannot."""
    if data["id"] != style_id:
        raise ValueError(f"the file of {style_id} says it is {data['id']}")
    drums, bass = data["drums"], data["bass"]
    unknown = set(data["sounds"]["808"]) - set(data["patches"]["808"])
    if unknown:
        raise ValueError(f"808 patches that are not described: {sorted(unknown)}")
    for low, high in ((data["tempo"]["min"], data["tempo"]["max"]), tuple(drums["rolls_per_loop"].values())):
        if low > high:
            raise ValueError("a range with its minimum above its maximum")

    def places(options: list) -> tuple:
        return tuple(tuple((bar, step) for bar, step in each) for each in options)

    def steps(options: list) -> tuple:
        return tuple(tuple(each) for each in options)

    return Style(
        id=data["id"],
        name=data["name"],
        tempo=(data["tempo"]["min"], data["tempo"]["max"]),
        mode=data["harmony"]["mode"],
        chord_roots=tuple(data["harmony"]["chord_roots"]),
        drums=Drums(
            kick_cells=tuple((tuple(first), tuple(second)) for first, second in drums["kick_cells"]),
            kick_turns=steps(drums["kick_turns"]),
            snare_pickups=steps(drums["snare_pickups"]),
            hat_pulses=steps(drums["hat_pulses"]),
            rolls=tuple(
                Roll(each["every"], each["steps"], tuple(each["velocity"]), tuple(each["tune"]))
                for each in drums["rolls"]
            ),
            roll_starts=tuple(drums["roll_starts"]),
            rolls_per_loop=(drums["rolls_per_loop"]["min"], drums["rolls_per_loop"]["max"]),
            open_hats=places(drums["open_hats"]),
            snaps=places(drums["snaps"]),
        ),
        bass=Bass(
            range=tuple(bass["range"]),
            follow_chance=bass["follow_chance"],
            between_chance=bass["between_chance"],
            pitches=bass["pitches"],
            slide_chance=bass["slide_chance"],
            slide_to=bass["slide_to"],
        ),
        sounds={kind: tuple(ids) for kind, ids in data["sounds"].items()},
        bass_patches=data["patches"]["808"],
    )
