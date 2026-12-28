"""Prints requests and the checksums of the files that this Python makes for them, as JSON.

    uv run python tools/demo_reference.py COUNT

web/e2e/demo.spec.ts sends the same requests to the Python in the browser. COUNT is the number per rhythm.
"""

import hashlib
import json
import random
import sys
from typing import Any
from uuid import UUID

from build_demo_assets import generator_data

from usul_worker.beat.edit import track_of
from usul_worker.beat.model import GENERATOR_VERSION, MAX_SEED, Track
from usul_worker.beat.trap import has_trap_layer
from usul_worker.browser import Generator
from usul_worker.catalog import catalog
from usul_worker.usul_template import load_usul, playable_usuls

SEEDS = [0, 1, 7, MAX_SEED]
AMOUNTS = [(0, 0, 0), (1, 1, 1), (0.5, 0.4, 0.5)]


def main(count: int) -> None:
    generator = Generator(json.dumps(generator_data()))
    model = next(entry for entry in catalog().drum_models.values() if entry.offered)
    random_ = random.Random(1)
    cases = []
    for usul_id in playable_usuls():
        usul = load_usul(usul_id)
        lowest, highest = int(usul.min_tempo.quarter_bpm * 2), int(usul.max_tempo.quarter_bpm * 2)
        for index in range(count):
            amounts = (
                AMOUNTS[index] if index < len(AMOUNTS) else [round(random_.random(), 2) for _ in range(3)]
            )
            kit = random_.choice(catalog().offered)
            preset = catalog().preset_for(usul, kit)
            payload: dict[str, Any] = {
                "usulId": usul_id,
                # Half values are tempos in eighth notes.
                "bpm": random_.randint(lowest, highest) / 2,
                "bars": 8,
                **dict(zip(("density", "variation", "groove"), amounts, strict=True)),
                "seed": SEEDS[index] if index < len(SEEDS) else random_.randint(0, MAX_SEED),
                "modelVersion": GENERATOR_VERSION,
                "kit": kit,
                "mixPreset": preset.id if preset else None,
                # Every second beat with a drum kit has learned drums, each style in turn.
                "drums": {"style": model.styles[index // 2 % len(model.styles)], "model": model.id}
                if has_trap_layer(usul) and index % 2
                else None,
            }
            message = {"jobId": str(UUID(int=random_.getrandbits(128))), "payload": payload}
            cases.append(_case(generator, message, kit))
            if index % 5 == 0:
                cases.append(_case(generator, _edit(message, cases[-1]["file"], random_), kit))
    for case in cases:
        case["file"] = hashlib.sha256(case["file"].encode()).hexdigest()
    json.dump({"python": sys.version.split()[0], "cases": cases}, sys.stdout)


def _case(generator: Generator, message: dict[str, Any], kit: str) -> dict[str, Any]:
    text, name = json.dumps(message), json.dumps({"name": kit, "version": "1", "sha256": "a" * 64})
    midi, file = generator.make(text, name)
    return {"message": text, "kit": name, "midi": hashlib.sha256(midi).hexdigest(), "file": file}


def _edit(message: dict[str, Any], file: str, random_: random.Random) -> dict[str, Any]:
    """Half of the strokes, louder or softer, with other sound settings."""
    events = [
        {
            "gridTick": event["grid_tick"],
            "offset": event["offset"],
            "stroke": event["stroke"],
            "role": event["role"],
            "velocity": random_.randint(1, 127),
        }
        for event in json.loads(file)["events"][::2]
    ]
    mix = {
        "darbukaSemitones": random_.randint(-12, 12) / 2,
        "strokes": [{"stroke": "tek", "gainDb": -3.5, "semitones": 2, "muted": False}],
    }
    assert any(track_of(event["stroke"]) is Track.DARBUKA for event in events)
    payload = message["payload"] | {"parentJobId": message["jobId"], "events": events, "mix": mix}
    return {"jobId": str(UUID(int=random_.getrandbits(128))), "payload": payload}


if __name__ == "__main__":
    main(int(sys.argv[1]))
