"""What a page needs to put a part together itself: its notes one by one, and the numbers for the mixer."""

import json

import numpy as np
import pytest
from job_requests import song_message

from usul_worker.beat.song import BAR, Note
from usul_worker.engine import dsp, instruments, mix, synth
from usul_worker.engine.dsp import SR
from usul_worker.pieces import Piece
from usul_worker.playback import SUMS, Playback, master_numbers, mastered
from usul_worker.style_file import load_style

STYLE = "hard-weight-draft"
CLOSE = 10 ** (-80 / 20)  # The limit C1 of docs/validation/editor-playback.md.


@pytest.fixture(scope="module")
def playback() -> Playback:
    payload = song_message(styleId=STYLE, bpm=170, key="F#", length="loop", seed=1)["payload"]
    return Playback(load_style(STYLE), payload)


def song_of(playback: Playback) -> str:
    return json.dumps(playback._opened.data)


def row(note: Note) -> list:
    return [note.tick, note.length, note.pitch, note.velocity, note.lane, note.slide, note.tune]


def added(playback: Playback, track: str, whole: np.ndarray, sounds: list, near=()) -> np.ndarray:
    """What the page does. `sounds` are lists of notes that belong together."""
    per_tick = playback._opened.song.flat().seconds_per_tick
    result = np.zeros(whole.shape)
    for notes in sounds:
        ticks = [tick for tick in near if -0.13 < (tick - notes[0].tick) * per_tick < 0.8]
        voice = playback.voice(0, track, json.dumps([row(note) for note in notes]), json.dumps(ticks))
        samples = np.frombuffer(voice, "<f4").reshape(-1, 2)
        level = 1 if track == "808" else synth.level(notes[0])
        dsp.add(result, synth.span(notes[0], per_tick)[0], samples * level)
    return result


@pytest.mark.parametrize("track", ["kick", "snare", "hats", "808", "growl"])
def test_a_track_is_the_sum_of_its_notes(playback, track):
    song = playback._opened.song
    tracks = song.parts[0].tracks
    audio, _ = playback.whole(song_of(playback), 0, track)
    whole = np.frombuffer(audio, "<f4").reshape(-1, 2)
    sounds: list[list[Note]] = []
    for note in sorted(tracks[track]):
        if note.slide and sounds:
            sounds[-1].append(note)
        else:
            sounds.append([note])
    if track == "808":  # A phrase ends early when the next one starts.
        starts = [Note(sound[0].tick, 1, sound[0].pitch, 0) for sound in sounds[1:]]
        for sound, after in zip(sounds, starts, strict=False):
            if after.tick <= sound[-1].tick + sound[-1].length + 10:
                sound.append(after)
    near = [note.tick for note in tracks["snare"]] if track == "hats" else ()
    ours = added(playback, track, whole, sounds, near)
    assert np.abs(ours - whole).max() < CLOSE * np.abs(whole).max()


@pytest.mark.parametrize("name", sorted(instruments.INSTRUMENTS))
def test_every_melody_instrument_can_be_added_up(name):
    """Also those that no approved song has: a new song can choose them."""
    notes = (Note(0, 300, 64, 90), Note(480, 700, 67, 120), Note(960, 240, 64, 60), Note(1700, 200, 71, 100))

    def rendered(of: tuple[Note, ...]) -> np.ndarray:
        return Piece("lead", (("instrument", name),), of, (), 140, 2, 2.0, 2).render()

    whole = rendered(notes)
    ours = np.sum([rendered((note,)).astype(float) for note in notes], axis=0)
    assert np.abs(ours - whole).max() < CLOSE * np.abs(whole).max()


def test_the_page_is_told_what_moves(playback):
    about = json.loads(playback.describe(song_of(playback), 0))
    assert about["sweep"] is None
    assert about["long"] - about["frames"] == pytest.approx(2 * BAR * about["perTick"] * SR, abs=1)
    assert {track for track, of in about["tracks"].items() if of["sums"]} == set(about["tracks"]) & set(SUMS)
    assert set(about["hits"]) >= {"closed_hat", "open_hat"}


def test_only_tracks_that_know_the_kick_make_room_for_it(playback):
    def ducking(track: str) -> list:
        return json.loads(playback.whole(song_of(playback), 0, track)[1])["ducking"]

    assert ducking("808") == [{"depth_db": 9.0, "hold": 0.035, "release": 0.13}]
    assert ducking("snare") == []


def test_the_numbers_of_the_mixer_are_those_of_the_master():
    numbers = json.loads(master_numbers())
    rng = np.random.default_rng(1)
    loop = dsp.filtered(rng.standard_normal((4000, 2)), dsp.low_pass(8000))
    steps = np.arange(-dsp.REACH, dsp.REACH + 1)
    for quarter, kernel in zip(dsp.QUARTERS, numbers["later"], strict=True):
        ours = np.sum(
            [np.roll(loop, -step, axis=0) * weight for step, weight in zip(steps, kernel, strict=True)],
            axis=0,
        )
        assert np.allclose(ours, dsp._between(loop)(quarter), atol=1e-12)
    # Below the true peak the master of a file is the same.
    quiet = loop * (0.5 / np.abs(loop).max())
    assert np.array_equal(mastered(quiet), mix.master(quiet, 0))
