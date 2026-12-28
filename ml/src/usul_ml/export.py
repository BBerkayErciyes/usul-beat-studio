"""Turns a trained network into the file that the worker and the browser read.

uv run --group train usul-ml-export gmd-gru-v1
"""

import argparse
import json
from pathlib import Path

import torch
import yaml
from usul_worker.beat.learned import ONE

from usul_ml.config import MODELS_DIR, RUNS_DIR
from usul_ml.frequency import pack, tables
from usul_ml.network import DrumNetwork

ATTRIBUTION = "Trained on the Groove MIDI Dataset by Google LLC, CC BY 4.0"
WEIGHTS = {
    "input": "gru.weight_ih_l0",
    "recurrent": "gru.weight_hh_l0",
    "input_bias": "gru.bias_ih_l0",
    "recurrent_bias": "gru.bias_hh_l0",
    "combination": "combination.weight",
    "combination_bias": "combination.bias",
    "detail": "detail.weight",
    "detail_bias": "detail.bias",
}


def model_content(model_id: str, network: DrumNetwork) -> dict:
    state = network.state_dict()
    weights = {}
    for name, key in WEIGHTS.items():
        values = torch.round(state[key].double() * ONE).long().flatten().tolist()
        if max(map(abs, values)) > 32767:
            raise SystemExit(f"{key} does not fit into 16 bits")
        weights[name] = pack("h", values)
    return {
        "format": 1,
        "kind": "gru",
        "id": model_id,
        "attribution": ATTRIBUTION,
        "hidden": network.hidden,
        "tables": tables(),
        "weights": weights,
    }


def load_network(run: Path) -> DrumNetwork:
    config = yaml.safe_load((run / "config.yaml").read_text(encoding="utf-8"))
    network = DrumNetwork(config["hidden"], config["dropout"])
    network.load_state_dict(torch.load(run / "model.pt", weights_only=True))
    network.eval()
    return network


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Export a trained drum model.")
    parser.add_argument("name", help="name of the run, which is also the model id")
    parser.add_argument("--out", type=Path, default=MODELS_DIR)
    arguments = parser.parse_args(argv)

    content = model_content(arguments.name, load_network(RUNS_DIR / arguments.name))
    arguments.out.mkdir(parents=True, exist_ok=True)
    path = arguments.out / f"{arguments.name}.json"
    path.write_text(json.dumps(content, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"{path}, {path.stat().st_size / 1024:.0f} KiB")
