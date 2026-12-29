"""Rendering in several processes gives the samples of one process, and keeps them."""

import os

import numpy as np
import pytest

from usul_worker.beat.arrange import compose
from usul_worker.engine import dsp
from usul_worker.pieces import OneBench
from usul_worker.song_render import _prepared, render_hook_loop
from usul_worker.style_file import load_style
from usul_worker.team import PieceStore, Team


@pytest.fixture(scope="module")
def song():
    return compose(load_style("hard-weight-draft"), 4, "loop")


def test_several_processes_and_threads_give_the_same_samples(song, tmp_path, monkeypatch):
    style = load_style("hard-weight-draft")
    alone = render_hook_loop(style, song, OneBench())
    monkeypatch.setattr(dsp, "threads", 3)
    team = Team(tmp_path, 2, 10**9)
    try:
        assert np.array_equal(render_hook_loop(style, song, team), alone)
        kept = {path: path.read_bytes() for path in tmp_path.glob("*/*.npy")}
        assert len(kept) == len(song.parts[0].tracks)

        # A damaged or deleted piece is made again.
        first, second, *_ = kept
        first.write_bytes(b"broken")
        second.unlink()
        assert np.array_equal(render_hook_loop(style, song, team), alone)
        assert first.read_bytes() == kept[first]
        assert second.read_bytes() == kept[second]
    finally:
        team.close()


def test_the_oldest_pieces_go_first(song, tmp_path):
    pieces = list(_prepared(load_style("hard-weight-draft"), song, OneBench()).pieces[0].values())[:3]
    store = PieceStore(tmp_path)
    for piece in pieces:
        store.save(piece, np.zeros((1000, 2), np.float32))
    for age, piece in enumerate((pieces[0], pieces[2], pieces[1])):
        path = next(tmp_path.glob(f"*/{piece.key}.npy"))
        os.utime(path, (1_000_000 - age, 1_000_000 - age))
    size = path.stat().st_size
    store.trim(2 * size)
    assert [store.has(piece) for piece in pieces] == [True, False, True]


def test_a_full_disk_does_not_stop_a_song(song, tmp_path):
    (tmp_path / "file").write_text("not a folder")
    store = PieceStore(tmp_path / "file")
    piece = next(iter(_prepared(load_style("hard-weight-draft"), song, OneBench()).pieces[0].values()))
    assert len(store.load(piece))
