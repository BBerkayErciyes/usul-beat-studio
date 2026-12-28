"""The baseline: for every style and step, how often each thing happens in the training data."""

import base64
import math
import struct

import numpy as np
from usul_worker.beat.learned import (
    COMBINATIONS,
    OFFSET_BINS,
    OFFSET_EDGES,
    ONE,
    STEPS,
    STYLES,
    VELOCITY_BINS,
    VELOCITY_EDGES,
    VOICES,
    bin_of,
    combination_of,
)

from usul_ml.groove_data import Performance

ALPHAS = (0.3, 1.0, 3.0, 10.0, 30.0, 100.0, 300.0, 1000.0)


def tables() -> dict[str, str]:
    """Sigmoid, tanh and exp as integers. A model file carries them, so nothing is computed where it runs."""
    centres = [(index + 0.5) / 256 - 8 for index in range(4096)]
    return {
        "sigmoid": pack("h", [round(ONE / (1 + math.exp(-x))) for x in centres]),
        "tanh": pack("h", [round(ONE * math.tanh(x)) for x in centres]),
        "exp": pack("I", [max(1, round(2**20 * math.exp(-index / 256))) for index in range(4096)]),
    }


def pack(code: str, values: list[int]) -> str:
    return base64.b64encode(struct.pack(f"<{len(values)}{code}", *values)).decode("ascii")


class Counts:
    def __init__(self, performances: list[Performance]) -> None:
        shape = (len(STYLES), STEPS)
        self.combinations = np.zeros((*shape, COMBINATIONS))
        self.velocities = np.zeros((*shape, len(VOICES), VELOCITY_BINS))
        self.offsets = np.zeros((*shape, len(VOICES), OFFSET_BINS))
        for performance in performances:
            style = performance.style_index
            for index, step in enumerate(performance.steps):
                at = (style, index % STEPS)
                self.combinations[at][combination_of(step)] += 1
                for voice, hit in enumerate(step):
                    if hit:
                        self.velocities[at][voice][bin_of(VELOCITY_EDGES, hit[0])] += 1
                        self.offsets[at][voice][bin_of(OFFSET_EDGES, hit[1])] += 1

    def model(self, alpha: float) -> dict:
        """A small style leans on what all styles do on this step, with the weight of alpha examples."""
        content = {
            "combinations": _logits(self.combinations, alpha),
            "velocities": _logits(self.velocities, alpha),
            "offsets": _logits(self.offsets, alpha),
        }
        return {
            "format": 1,
            "kind": "frequency",
            "tables": {"exp": tables()["exp"]},
            "styles": {
                style: [{key: value[number][step] for key, value in content.items()} for step in range(STEPS)]
                for number, style in enumerate(STYLES)
            },
        }


def _logits(counts: np.ndarray, alpha: float) -> list:
    shared = counts.sum(axis=0, keepdims=True) + 0.5
    shared /= shared.sum(axis=-1, keepdims=True)
    probability = counts + alpha * shared
    probability /= probability.sum(axis=-1, keepdims=True)
    return np.round(np.log(probability) * ONE).astype(int).tolist()
