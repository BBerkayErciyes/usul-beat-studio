"""What was approved by ear keeps its sound.

Six songs and twelve rhythm loops were approved on 2026-12-29, their polish with it (tag rap-approved-2).
`data/approved.json` holds what the code of that tag gives and is not written again. A change that was asked for
is listed in `data/approved_changes.json` with the new values: only the items in CHANGEABLE may appear there. The
first intro, hook and verse of a dark song may not change. The instruments of the hard songs were to move
further apart, there the kick and the 808 may not change. New ideas are new variants.

Every item is held twice: a digest of everything that decides the sound (notes, sounds, patches, levels,
transitions), and the energy in 8 bands over half second slices of the audio, which catches a change of the
engine. Rendering the songs takes some minutes, so their audio is checked when APPROVED_SONGS=1, as CI does.

    UPDATE_APPROVED_CHANGES=1 APPROVED_SONGS=1 uv run pytest tests/test_approved.py
"""

import json
import os
from itertools import pairwise
from pathlib import Path

import numpy as np
import pytest
from approved_items import digest_of_loop, digest_of_song, song_of

from usul_worker.beat.rap import generate
from usul_worker.engine.dsp import SR
from usul_worker.song_render import render_loop, render_song
from usul_worker.style_file import load_style

DATA = Path(__file__).with_name("data")
APPROVED = DATA / "approved.json"
CHANGES = DATA / "approved_changes.json"

STYLES = {"dark": "dark-atmos-draft", "hard": "hard-weight-draft"}
SONGS = [("dark", 1), ("dark", 2), ("dark", 3), ("hard", 1), ("hard", 2), ("hard", 4)]
LOOPS = [(style, seed) for style in STYLES for seed in range(1, 7)]
# The fixes asked for after that listening: more breaks and more change between the repeats of every song, the
# outros, hard songs further apart, the stutter of hard loop 2 and the click of hard loop 5.
CHANGEABLE = {f"song {style}-{seed}" for style, seed in SONGS} | {"loop hard-2", "loop hard-5"}

EDGES = (20, 60, 120, 300, 800, 2000, 5000, 10000, 20000)
FLOOR_DB = -50.0
TOLERANCE_DB = 0.3


def cells(audio: np.ndarray) -> np.ndarray:
    """Energy in dB, slices of half a second x bands."""
    size = SR // 2
    count = len(audio) // size
    pieces = audio[: size * count].reshape(count, size, 2)
    power = (np.abs(np.fft.rfft(pieces, axis=1)) ** 2).sum(axis=2) / size
    frequency = np.fft.rfftfreq(size, 1 / SR)
    bands = [power[:, (frequency >= low) & (frequency < high)].sum(axis=1) for low, high in pairwise(EDGES)]
    return np.round(10 * np.log10(np.stack(bands, axis=1) + 1e-12), 1)


def stored(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def write(path: Path, data: dict) -> None:
    path.write_text(
        json.dumps(data, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8", newline="\n"
    )


def check(name: str, field: str, value) -> None:
    """Against the approved value, or against the value of an asked-for change."""
    if os.environ.get("RECORD_APPROVED"):
        data = stored(APPROVED)
        data.setdefault(name, {})[field] = value
        write(APPROVED, data)
        return
    approved, changes = stored(APPROVED), stored(CHANGES)
    expected = changes.get(name, {}).get(field, approved[name][field])
    same = _same(field, expected, value)
    if not same and os.environ.get("UPDATE_APPROVED_CHANGES") and name in CHANGEABLE:
        changes.setdefault(name, {})[field] = value
        write(CHANGES, changes)
        return
    assert same, f"{name}: the {field} differs from what was approved"


def _same(field: str, expected, value) -> bool:
    if field != "audio":
        return expected == value
    before, after = np.array(expected), np.array(value)
    if before.shape != after.shape:
        return False
    floor = before.max() + FLOOR_DB
    heard = before > floor
    return (
        float(np.abs(after - before)[heard].max()) < TOLERANCE_DB
        and after[~heard].max(initial=-np.inf) < floor + 3
    )


def test_only_asked_for_changes_are_listed():
    assert set(stored(CHANGES)) <= CHANGEABLE


@pytest.mark.parametrize(("style", "seed"), LOOPS)
def test_an_approved_loop_is_the_same(style, seed):
    loaded = load_style(STYLES[style])
    name = f"loop {style}-{seed}"
    check(name, "notes", digest_of_loop(loaded, seed))
    check(name, "audio", cells(render_loop(loaded, seed)).tolist())


@pytest.mark.parametrize(("style", "seed"), SONGS)
def test_the_notes_of_an_approved_song_are_the_same(style, seed):
    loaded = load_style(STYLES[style])
    parts = digest_of_song(loaded, song_of(loaded, seed))
    check(f"song {style}-{seed}", "notes", parts)
    if style == "dark":
        assert parts[:3] == stored(APPROVED)[f"song {style}-{seed}"]["notes"][:3]


@pytest.mark.parametrize("seed", [1, 4])  # The hook of hard 2 has the stutter that was to be fixed.
def test_the_drums_and_808_of_an_approved_hard_song_are_the_same(seed):
    loaded = load_style(STYLES["hard"])
    song = song_of(loaded, seed)
    hook = next(part for part in song.parts if part.name == "hook")
    beat = generate(loaded, seed)
    assert {name: hook.tracks[name] for name in ("kick", "808")} == {
        name: beat.tracks[name] for name in ("kick", "808")
    }
    check(f"loop hard-{seed}", "notes", digest_of_loop(loaded, seed))


@pytest.mark.skipif(not os.environ.get("APPROVED_SONGS"), reason="renders for minutes, set APPROVED_SONGS=1")
@pytest.mark.parametrize(("style", "seed"), SONGS)
def test_the_audio_of_an_approved_song_is_the_same(style, seed):
    loaded = load_style(STYLES[style])
    check(f"song {style}-{seed}", "audio", cells(render_song(loaded, song_of(loaded, seed)).mix).tolist())
