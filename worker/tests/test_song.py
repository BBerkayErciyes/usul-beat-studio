"""Full songs: their form, what happens between the parts, and the room that a verse leaves."""

from io import BytesIO

import numpy as np
import pytest
from mido import MidiFile

from usul_worker.beat.arrange import compose
from usul_worker.beat.rap import RHYTHM
from usul_worker.beat.song import BAR, STEP
from usul_worker.engine.dsp import SR
from usul_worker.song_midi import write_midi
from usul_worker.song_render import render_loop, render_song
from usul_worker.song_test import voice_room
from usul_worker.style_file import load_style

STYLE_IDS = ("dark-atmos-draft", "hard-weight-draft")


@pytest.mark.parametrize("style_id", STYLE_IDS)
def test_a_song_has_its_form_and_lasts_about_two_minutes(style_id):
    style = load_style(style_id)
    varied = 0
    for seed in range(1, 13):
        song = compose(style, seed)
        names = [part.name for part in song.parts]
        assert names[0] == "intro" and names[-1] == "outro" and names.count("hook") >= 3
        assert 105 <= song.bars * 240 / song.beat.bpm <= 135
        assert song == compose(style, seed)
        for part in song.parts:
            total = part.section.bars * BAR
            assert all(0 <= n.tick < total for notes in part.tracks.values() for n in notes)
            if part.name == "verse":  # The motif only answers, quietly, in two bars.
                motif = style.music[style.grooves[part.beat.groove].colour].motif_track
                assert {n.tick // BAR for n in part.tracks.get(motif, ())} <= set(part.section.answer_bars)
            if "drop" in part.entry.end and "roll" not in part.entry.end:  # No drums or 808 at the end.
                last = total - 4 * STEP
                assert not [n for t in RHYTHM for n in part.tracks.get(t, ()) if n.tick + n.length > last]
            if "roll" in part.entry.end:  # Only the snare carries over the drop-out.
                last = total - 4 * STEP
                others = [n for t in RHYTHM if t != "snare" for n in part.tracks.get(t, ())]
                assert not [n for n in others if n.tick + n.length > last]
                assert len([n for n in part.tracks["snare"] if n.tick >= total - 8 * STEP]) == 12
        hooks = [part.tracks for part in song.parts if part.name == "hook"]
        verses = [part.tracks for part in song.parts if part.name == "verse"]
        # A hook comes back as it was, apart from what leads out of it.
        assert hooks[0]["kick"][:8] == hooks[-1]["kick"][:8]
        assert len(verses) == 2
        varied += verses[0] != verses[1]
        assert "kick" not in song.parts[0].tracks
    assert varied >= 11  # A second verse has other turns, rolls or 808 notes.


def test_only_the_hard_style_switches_its_beat():
    for style_id in STYLE_IDS:
        song = compose(load_style(style_id), 1)
        switched = [part for part in song.parts if part.section.other_groove]
        assert bool(switched) == style_id.startswith("hard")
        for part in switched:
            assert part.beat.groove != song.beat.groove
            assert (part.beat.bpm, part.beat.tonic) == (song.beat.bpm, song.beat.tonic)


def test_the_midi_file_holds_the_whole_song():
    song = compose(load_style(STYLE_IDS[0]), 1)
    midi = MidiFile(file=BytesIO(write_midi(song.flat())))
    assert sum(message.time for message in midi.tracks[0]) == song.bars * BAR


@pytest.fixture(scope="module")
def rendered():
    song = compose(load_style("hard-weight-draft"), 1)
    return song, render_song(load_style("hard-weight-draft"), song)


def test_a_song_is_clean(rendered):
    song, audio = rendered
    assert np.abs(audio.mix).max() < 10 ** (-1 / 20) + 1e-6
    # It starts and ends quietly: nothing comes back from the other end.
    assert np.abs(audio.mix[:100]).max() < 0.05
    assert np.abs(audio.mix[-SR // 2 :]).max() < 0.05
    assert abs(len(audio.mix) / SR - (song.bars + 2) * 240 / song.beat.bpm) < 0.1


def test_a_verse_leaves_room_for_a_voice(rendered):
    song, audio = rendered
    assert voice_room(song, audio) < -4


def test_a_loop_is_drums_and_808_alone():
    loop = render_loop(load_style("dark-atmos-draft"), 2)
    assert np.abs(loop).max() < 10 ** (-1 / 20) + 1e-6
    assert np.abs(loop[0] - loop[-1]).max() < 0.1


def test_the_rich_variant_has_the_same_rhythm_and_more_layers():
    plain, rich = load_style("dark-atmos-draft"), load_style("dark-atmos-rich-draft")
    for seed in range(1, 7):
        first, second = compose(plain, seed), compose(rich, seed)
        assert first.beat.tracks == second.beat.tracks and first.beat.sounds == second.beat.sounds
        for one, other in zip(first.parts, second.parts, strict=True):
            assert set(one.tracks) < set(other.tracks)
            assert all(other.tracks[name] == notes for name, notes in one.tracks.items())
