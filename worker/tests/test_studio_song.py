"""What the studio adds to the approved songs: lengths, tempo and key of the user, the loop and the stems."""

from itertools import pairwise

import numpy as np
import pytest

from usul_worker import song_render
from usul_worker.beat.arrange import LENGTHS, compose
from usul_worker.engine.dsp import SR
from usul_worker.song_render import render_hook_loop, render_loop_stems
from usul_worker.style_file import OFFERED, load_style

SEEDS = range(1, 7)


@pytest.mark.parametrize("style_id", OFFERED)
def test_every_length_has_its_minutes(style_id):
    style = load_style(style_id)
    for seed in SEEDS:
        for length, low, high in (("2min", 105, 135), ("3min", 160, 205), ("4min", 215, 275)):
            song = compose(style, seed, length)
            assert low <= song.bars * 240 / song.beat.bpm <= high, (seed, length)
        assert compose(style, seed, "loop").bars == 8


@pytest.mark.parametrize("style_id", OFFERED)
def test_a_longer_song_has_the_same_material_and_does_not_repeat_itself(style_id):
    style = load_style(style_id)
    for seed in SEEDS:
        short = compose(style, seed)
        for length in ("3min", "4min"):
            song = compose(style, seed, length)
            assert song.beat == short.beat
            # It starts as the approved song does.
            assert song.parts[:3] == short.parts[:3]
            seen = [(part.tracks, part.entry) for part in song.parts]
            assert all(a != b for a, b in pairwise(seen))
            hooks = [part for part in song.parts if part.name.startswith("hook")]
            verses = [part for part in song.parts if part.name.startswith("verse")]
            # Slow bars are long: boom bap has two verses in three minutes, not three.
            slow = style.tempo[1] < 135
            assert len(hooks) >= (3 if slow else 4) and len(verses) >= (2 if slow else 3)
            assert len({repr(sorted(part.tracks.items())) for part in hooks}) >= 3
            assert len({repr(sorted(part.tracks.items())) for part in verses}) >= max(2, len(verses) - 1)


@pytest.mark.parametrize("style_id", OFFERED)
def test_tempo_and_key_of_the_user_leave_the_rhythm(style_id):
    style = load_style(style_id)
    plain = compose(style, 1)
    chosen = compose(style, 1, bpm=style.tempo[0], tonic=(plain.beat.tonic + 1) % 12)
    assert chosen.beat.bpm == style.tempo[0] and chosen.beat.tonic == (plain.beat.tonic + 1) % 12
    for one, other in zip(plain.parts, chosen.parts, strict=True):
        for track in ("kick", "snare", "hats", "percussion"):
            assert one.tracks.get(track) == other.tracks.get(track)
        assert [n.tick for n in one.tracks.get("808", ())] == [n.tick for n in other.tracks.get("808", ())]
    assert compose(style, 1, bpm=plain.beat.bpm, tonic=plain.beat.tonic) == plain


def test_an_unknown_length_is_refused():
    assert "5min" not in LENGTHS
    with pytest.raises(KeyError):
        compose(load_style(OFFERED[0]), 1, "5min")


def test_the_stems_of_a_loop_add_up_to_it():
    style = load_style("hard-weight-draft")
    song = compose(style, 4, "loop")
    stems = dict(render_loop_stems(style, song))
    assert set(stems) == set(song.parts[0].tracks)
    # What the master gets: all instruments together, with what rings on brought back to the start.
    prepared = song_render._prepared(style, song)
    length = round(song.bars * 240 / song.beat.bpm * SR)
    premix = song_render._wrapped(song_render._laid(song, prepared), length)
    premix *= song_render.dsp.db(song_render.HEADROOM_DB) / np.abs(premix).max()
    total = sum(stems.values())
    assert len(total) == len(render_hook_loop(style, song)) == length
    assert np.abs(total - premix).max() < 1e-4
