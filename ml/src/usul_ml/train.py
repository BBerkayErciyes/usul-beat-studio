"""Trains the drum model from a config file.

    uv run --group train usul-ml-train configs/gmd-gru-v1.yaml

Writes runs/<name>/model.pt, metrics.jsonl and the config. The test split is not read here.
"""

import argparse
import json
import random
import shutil
import time
from pathlib import Path

import numpy as np
import torch
import yaml

from usul_ml.config import RUNS_DIR
from usul_ml.groove_data import load
from usul_ml.network import DrumNetwork, losses
from usul_ml.sequences import WINDOW, Windows, windows_of

FIELDS = (
    "name", "seed", "hidden", "dropout", "learning_rate", "weight_decay", "batch_size",
    "max_epochs", "patience", "max_minutes", "hop_bars",
)  # fmt: skip


def read_config(path: Path) -> dict:
    config = yaml.safe_load(path.read_text(encoding="utf-8"))
    if set(config) != set(FIELDS):
        raise SystemExit(f"{path} needs exactly these keys: {', '.join(FIELDS)}")
    return config


def _batch(windows: Windows, rows: np.ndarray) -> tuple[torch.Tensor, ...]:
    arrays = (windows.inputs, windows.combinations, windows.velocities, windows.offsets, windows.mask)
    return tuple(torch.from_numpy(array[rows]) for array in arrays)


@torch.no_grad()
def measure(network: DrumNetwork, windows: Windows) -> dict[str, float]:
    """Negative log likelihood per step, in nats."""
    network.eval()
    totals = np.zeros(4)
    for at in range(0, len(windows), 64):
        rows = np.arange(at, min(at + 64, len(windows)))
        totals += [float(value) for value in losses(network, *_batch(windows, rows))]
    hits, velocity, offset = totals[:3] / totals[3]
    return {"total": hits + velocity + offset, "hits": hits, "velocity": velocity, "offset": offset}


def train(config: dict, directory: Path) -> dict[str, float]:
    random.seed(config["seed"])
    np.random.seed(config["seed"])
    torch.manual_seed(config["seed"])
    torch.set_num_threads(1)  # One thread, so a second run gives the same weights.
    torch.use_deterministic_algorithms(True)

    performances, _ = load()
    split = {name: [p for p in performances if p.split == name] for name in ("train", "validation")}
    training = windows_of(split["train"], config["hop_bars"] * 16)
    validation = windows_of(split["validation"], WINDOW)
    print(f"{len(training)} training windows, {len(validation)} validation windows", flush=True)

    network = DrumNetwork(config["hidden"], config["dropout"])
    optimizer = torch.optim.AdamW(
        network.parameters(), lr=config["learning_rate"], weight_decay=config["weight_decay"]
    )
    order = np.random.default_rng(config["seed"])
    best, best_epoch = None, 0
    started = time.monotonic()
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / "metrics.jsonl").open("w", encoding="utf-8") as log:
        for epoch in range(1, config["max_epochs"] + 1):
            network.train()
            rows = order.permutation(len(training))
            for at in range(0, len(rows), config["batch_size"]):
                hits, velocity, offset, steps = losses(
                    network, *_batch(training, rows[at : at + config["batch_size"]])
                )
                optimizer.zero_grad()
                ((hits + velocity + offset) / steps).backward()
                torch.nn.utils.clip_grad_norm_(network.parameters(), 1.0)
                optimizer.step()

            minutes = (time.monotonic() - started) / 60
            result = measure(network, validation)
            log.write(json.dumps({"epoch": epoch, "minutes": round(minutes, 2), **result}) + "\n")
            log.flush()
            if best is None or result["total"] < best["total"]:
                best, best_epoch = result, epoch
                torch.save(network.state_dict(), directory / "model.pt")
            if epoch % 5 == 0 or epoch == 1:
                print(
                    f"epoch {epoch}: validation {result['total']:.4f}, best {best['total']:.4f} "
                    f"at {best_epoch}, {minutes:.1f} min",
                    flush=True,
                )
            if epoch - best_epoch >= config["patience"] or minutes >= config["max_minutes"]:
                break
    print(f"best: epoch {best_epoch}, {json.dumps({key: round(float(v), 4) for key, v in best.items()})}")
    return best


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Train the drum model.")
    parser.add_argument("config", type=Path)
    path = parser.parse_args(argv).config
    config = read_config(path)
    directory = RUNS_DIR / config["name"]
    train(config, directory)
    if path.resolve() != (directory / "config.yaml").resolve():
        shutil.copyfile(path, directory / "config.yaml")
