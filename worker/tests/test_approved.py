"""What was approved by ear keeps its sound.

`data/approved.json` holds what the code of the tag rap-approved-3 gives: the six songs and twelve rhythm
loops of 2026-12-29 with the fixes that were asked for and heard afterwards, and the richer dark variant. It
is not written again. New ideas are new styles.

Every item is held twice: a digest of everything that decides the sound (notes, sounds, patches, levels,
transitions), and the energy in 8 bands over half second slices of the audio, which catches a change of the
engine. The digests also cover seeds that were not on a listening page, in every length: whoever has made a
song with one of them gets the same song again. Rendering the songs takes some minutes, so their audio is
checked when APPROVED_SONGS=1, as CI does.
"""

import hashlib
import json
import os
from itertools import pairwise
from pathlib import Path

import numpy as np
import pytest
from approved_items import digest_of_loop, digest_of_song, song_of

from usul_worker.beat.arrange import LENGTHS, compose
from usul_worker.beat.choice import with_choices
from usul_worker.beat.writing import written_for
from usul_worker.engine.dsp import SR
from usul_worker.song_render import render_hook_loop, render_loop, render_song
from usul_worker.style_file import load_style

# The seeds of the four written styles on the listening page of the tag rap-approved-4. All other seeds of
# these styles may change. Their texture was crackle, which was turned down, so it is not compared.
HEARD = {
    "drill-draft": (1, 2, 3),
    "boom-bap-draft": (1, 2),
    "melodic-trap-draft": (1, 2, 3, 4),
    "memphis-phonk-draft": (1, 2, 3),
}
TEXTURE = ("groan", "vinyl", "haze")

DATA = Path(__file__).with_name("data")
APPROVED = DATA / "approved.json"

STYLES = {"dark": "dark-atmos-draft", "rich": "dark-atmos-rich-draft", "hard": "hard-weight-draft"}
SONGS = [("dark", 1), ("dark", 2), ("dark", 3), ("hard", 1), ("hard", 2), ("hard", 4), ("rich", 1)]
LOOPS = [(style, seed) for style in ("dark", "hard") for seed in range(1, 7)]
SEEDS = range(1, 25)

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
    if os.environ.get("RECORD_APPROVED"):
        data = stored(APPROVED)
        data.setdefault(name, {})[field] = value
        write(APPROVED, data)
        return
    assert _same(field, stored(APPROVED)[name][field], value), f"{name}: the {field} is not what was approved"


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


@pytest.mark.parametrize(("style", "seed"), LOOPS)
def test_an_approved_loop_is_the_same(style, seed):
    loaded = load_style(STYLES[style])
    name = f"loop {style}-{seed}"
    check(name, "notes", digest_of_loop(loaded, seed))
    check(name, "audio", cells(render_loop(loaded, seed)).tolist())


@pytest.mark.parametrize(("style", "seed"), SONGS)
def test_the_notes_of_an_approved_song_are_the_same(style, seed):
    loaded = load_style(STYLES[style])
    check(f"song {style}-{seed}", "notes", digest_of_song(loaded, song_of(loaded, seed)))


@pytest.mark.parametrize("length", LENGTHS)
@pytest.mark.parametrize("style", STYLES)
def test_every_seed_of_an_approved_style_gives_the_same_notes(style, length):
    loaded = load_style(STYLES[style])
    songs = [digest_of_song(loaded, compose(loaded, seed, length)) for seed in SEEDS]
    check(f"seeds {style}", length, hashlib.sha256(repr(songs).encode()).hexdigest())


@pytest.mark.skipif(not os.environ.get("APPROVED_SONGS"), reason="renders for minutes, set APPROVED_SONGS=1")
@pytest.mark.parametrize(("style", "seed"), SONGS)
def test_the_audio_of_an_approved_song_is_the_same(style, seed):
    loaded = load_style(STYLES[style])
    check(f"song {style}-{seed}", "audio", cells(render_song(loaded, song_of(loaded, seed)).mix).tolist())


@pytest.mark.parametrize("style_id", HEARD)
def test_the_notes_of_a_heard_seed_are_the_same(style_id):
    loaded = load_style(style_id)
    for seed in HEARD[style_id]:
        of = written_for(loaded, seed)
        songs = [digest_of_song(of, compose(loaded, seed, length), TEXTURE) for length in LENGTHS]
        check(f"heard {style_id}-{seed}", "notes", hashlib.sha256(repr(songs).encode()).hexdigest())


@pytest.mark.skipif(not os.environ.get("APPROVED_SONGS"), reason="renders for a minute, set APPROVED_SONGS=1")
@pytest.mark.parametrize(("style_id", "seed"), [(name, seed) for name in HEARD for seed in HEARD[name]])
def test_the_audio_of_a_heard_seed_is_the_same(style_id, seed):
    loaded = load_style(style_id)
    song = with_choices(compose(loaded, seed, "loop"), loaded, {"texture": "off"})
    check(f"heard {style_id}-{seed}", "audio", cells(render_hook_loop(loaded, song)).tolist())
