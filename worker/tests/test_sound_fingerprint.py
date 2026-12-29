"""The sound of the sound test does not change unnoticed, for example by making the engine faster.

`sound_fingerprint.json` holds, for every stem and file, the energy in 8 frequency bands over 32 slices of
time. It was first recorded from the engine before it was optimized. After a meant change of the sound, write
it again with `UPDATE_SOUND_FINGERPRINT=1 uv run pytest tests/test_sound_fingerprint.py`.
"""

import json
import os
from itertools import pairwise
from pathlib import Path

import numpy as np

from usul_worker.engine.dsp import SR
from usul_worker.sound_test import render_all

STORED = Path(__file__).with_name("sound_fingerprint.json")
SLICES = 32
EDGES = (20, 60, 120, 300, 800, 2000, 5000, 10000, 20000)
FLOOR_DB = -50.0  # Against the loudest cell of the same audio. What is quieter is not compared.
TOLERANCE_DB = 0.3
DRIVE_TOLERANCE_DB = 0.15


def cells(audio: np.ndarray) -> np.ndarray:
    """Energy in dB, slices x bands."""
    size = len(audio) // SLICES
    pieces = audio[: size * SLICES].reshape(SLICES, size, 2)
    power = (np.abs(np.fft.rfft(pieces, axis=1)) ** 2).sum(axis=2) / size
    frequency = np.fft.rfftfreq(size, 1 / SR)
    bands = [power[:, (frequency >= low) & (frequency < high)].sum(axis=1) for low, high in pairwise(EDGES)]
    return 10 * np.log10(np.stack(bands, axis=1) + 1e-12)


def fingerprint() -> dict:
    result = {}
    for take, rendered in render_all().items():
        audio = {f"stem {name}": value for name, value in rendered.stems.items()}
        audio |= {f"file {name}": value for name, value in rendered.files.items()}
        result[take] = {
            "drive_db": round(float(rendered.drive_db), 3),
            "audio": {name: np.round(cells(value), 2).tolist() for name, value in audio.items()},
        }
    return result


def test_the_sound_is_the_recorded_one():
    now = fingerprint()
    if os.environ.get("UPDATE_SOUND_FINGERPRINT"):
        STORED.write_text(json.dumps(now, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    stored = json.loads(STORED.read_text(encoding="utf-8"))
    assert set(now) == set(stored)
    for take, expected in stored.items():
        assert abs(now[take]["drive_db"] - expected["drive_db"]) < DRIVE_TOLERANCE_DB, take
        assert set(now[take]["audio"]) == set(expected["audio"]), take
        for name, values in expected["audio"].items():
            before, after = np.array(values), np.array(now[take]["audio"][name])
            floor = before.max() + FLOOR_DB
            heard = before > floor
            worst = float(np.abs(after - before)[heard].max())
            assert worst < TOLERANCE_DB, f"{take}, {name}: a cell moved by {worst:.2f} dB"
            assert after[~heard].max(initial=-np.inf) < floor + 3, f"{take}, {name}: something new appeared"
