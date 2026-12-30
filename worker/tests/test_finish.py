"""The finished mix: what it promises, and that it is an option."""

from functools import cache

import numpy as np
import pytest

from usul_worker import song_render
from usul_worker.beat.arrange import compose
from usul_worker.beat.choice import song_with
from usul_worker.engine import dsp, finish
from usul_worker.engine.dsp import SR
from usul_worker.loudness import loudness
from usul_worker.song_render import render_hook_loop, render_loop_stems
from usul_worker.style_file import OFFERED, load_style

STYLES = [name for name in OFFERED if "rich" not in name]


@cache
def loops(style_id: str) -> tuple[np.ndarray, np.ndarray]:
    style = load_style(style_id)
    song = compose(style, 1, "loop")
    return render_hook_loop(style, song), render_hook_loop(style, song, polished=True)


def distance(loop: np.ndarray) -> float:
    return float(np.abs(finish.octaves_of(loop)[2:] - np.array(finish.TARGET_DB)[2:]).mean())


@pytest.mark.parametrize("style_id", STYLES)
def test_the_tone_comes_closer_at_the_same_level(style_id):
    plain, polished = loops(style_id)
    assert distance(polished) < distance(plain)
    assert np.abs(finish.octaves_of(polished) - finish.octaves_of(plain)).max() < 6
    assert loudness(polished) == pytest.approx(song_render.MASTER_LUFS, abs=0.5)
    assert dsp.true_peak(polished) <= dsp.db(-0.99)


@pytest.mark.parametrize("style_id", STYLES)
def test_it_is_wider_but_not_in_the_bass(style_id):
    def width(loop: np.ndarray, low: float, high: float) -> float:
        hz = np.fft.rfftfreq(len(loop), 1 / SR)
        band = (hz >= low) & (hz < high)
        mid, side = np.fft.rfft(loop.mean(axis=1))[band], np.fft.rfft(loop[:, 0] - loop[:, 1])[band] / 2
        return 10 * np.log10((np.abs(side) ** 2).sum() / (np.abs(mid) ** 2).sum())

    plain, polished = loops(style_id)
    assert width(plain, 800, 4000) + 1 < width(polished, 800, 4000) < -3
    assert width(polished, 25, 100) < -35


def test_mono_loses_nothing():
    sound = np.random.default_rng(1).standard_normal((SR, 2)) / 10
    assert np.allclose(finish.tops(sound).mean(axis=1), sound.mean(axis=1))


def test_silence_stays_silent():
    silence = np.zeros((SR, 2))
    assert not np.abs(finish.Finish.of(silence)(silence)).max()


def test_the_stems_have_its_width_and_still_add_up():
    style = load_style("hard-weight-draft")
    song = compose(style, 4, "loop")
    total = sum(audio for _, audio in render_loop_stems(style, song, polished=True))
    prepared = song_render._prepared(style, song, polished=True)
    premix = song_render._wrapped(song_render._laid(song, prepared), len(total))
    premix *= song_render.dsp.db(song_render.HEADROOM_DB) / np.abs(premix).max()
    assert np.abs(total - premix).max() < 1e-4


def test_the_choice_leaves_the_notes_and_cannot_be_off():
    style = load_style("drill-draft")
    assert song_with(style, 3, "2min", {"finish": "polished"}) == compose(style, 3)
    with pytest.raises(ValueError, match="no mix off"):
        song_with(style, 3, "2min", {"finish": "off"})
