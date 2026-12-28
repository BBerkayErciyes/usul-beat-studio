"""The kit as two files for the browser: every take in one WAV file, and where to find them.

The takes are those that the sampler uses, so the preview in the browser has the same sounds.
"""

import json
from dataclasses import dataclass

import numpy as np

from usul_worker.kit import Kit
from usul_worker.wav import SAMPLE_RATE, encode_wav


@dataclass(frozen=True, slots=True)
class KitBundle:
    description: bytes
    wav: bytes


def bundle(kit: Kit) -> KitBundle:
    takes: list[np.ndarray] = []
    start = 0
    sounds = {}
    for stroke, sound in kit.sounds.items():
        layers = []
        for layer in sound.layers:
            places = []
            for take in layer.takes:
                places.append({"start": start, "frames": len(take)})
                takes.append(take)
                start += len(take)
            layers.append({"max_velocity": layer.max_velocity, "takes": places})
        sounds[stroke.value] = {"gain_db": sound.gain_db, "pan": sound.pan, "layers": layers}

    audio = np.concatenate(takes)
    if np.array_equal(audio[:, 0], audio[:, 1]):
        audio = audio[:, :1]
    description = {
        "format_version": 1,
        "name": kit.name,
        "version": kit.version,
        "sha256": kit.sha256,
        "sample_rate": SAMPLE_RATE,
        "frames": start,
        "sounds": sounds,
    }
    return KitBundle((json.dumps(description, indent=1) + "\n").encode(), encode_wav(audio))
