"""The sound test of the rap studio: clean files, variants that change one thing, CC0 sounds only."""

from dataclasses import astuple
from io import BytesIO

import numpy as np
import pytest
import yaml
from mido import MidiFile

from usul_worker import sound_test
from usul_worker.beat.song import BAR
from usul_worker.config import REPO_ROOT
from usul_worker.engine import mix
from usul_worker.engine.sounds import SOUNDS
from usul_worker.song_midi import write_midi
from usul_worker.sound_test import DRUMS, STYLES, Renderer, Setup, render_all, write_sound_test
from usul_worker.sound_test_checks import check_style
from usul_worker.sound_test_loops import LOOPS
from usul_worker.wav import decode_wav


@pytest.fixture(scope="module")
def rendered():
    return render_all()


@pytest.fixture(scope="module", params=list(STYLES))
def checked(request, rendered):
    return request.param, rendered[request.param], check_style(rendered[request.param], request.param)


def test_no_file_clips_and_all_have_the_same_loudness(rendered):
    levels = []
    for result in rendered.values():
        for audio in result.files.values():
            assert np.abs(audio).max() < 10 ** (-1 / 20)
            levels.append(mix.measured(audio))
    assert max(levels) - min(levels) < 0.05
    assert -11.5 < levels[0] < -9.5


def test_the_loop_point_has_no_step(checked):
    _, _, values = checked
    assert values["stem_seam_worst"] < 1
    assert all(each["seam"] < 1 for each in values["files"].values())


def test_the_low_end_is_tuned_mono_and_not_cancelled(checked):
    _, _, values = checked
    assert values["808_notes_measured"] > 20
    assert values["808_tuning_error_cents_worst"] < 10
    assert values["kick_and_808"]["sum_against_parts_db_worst"] > -4
    assert values["kick_and_808"]["808_against_kick_db_median"] < -4
    assert values["low_end_side_against_mid_db"] < -30


def test_the_stems_add_up_to_the_loop_before_the_master(checked):
    _, result, _ = checked
    again = mix.master(mix.total(result.stems), result.drive_db)
    ratio = np.abs(result.files["1-main"]).max() / np.abs(again).max()
    np.testing.assert_allclose(result.files["1-main"], again * ratio, atol=1e-9)
    assert max(np.abs(stem).max() for stem in result.stems.values()) < 1


@pytest.mark.parametrize("style_id", list(STYLES))
def test_a_variant_changes_one_thing(rendered, style_id):
    result = rendered[style_id]
    renderer = Renderer(style_id)
    everything = Setup(synth_drums=True, other_808=True, other_pad=True, other_melody=True)
    other = renderer.stems(everything)
    changed = {
        name
        for name, stem in result.stems.items()
        if not np.array_equal(other[name] * result.premix_gain, stem)
    }
    expected = {*DRUMS, "808", "pad", "melody"} & set(renderer.names())
    assert changed == expected
    for name, setup, stems in STYLES[style_id].variants:
        assert sum(astuple(setup)) == 1
        assert set(result.variant_stems[name]) == set(stems) & set(renderer.names())
        assert not np.array_equal(result.files[name], result.files["1-main"])


def test_the_files_are_written(rendered, tmp_path):
    write_sound_test(tmp_path, rendered)
    for style, result in rendered.items():
        frames = len(result.files["1-main"])
        assert len(decode_wav((tmp_path / style / "1-main.wav").read_bytes())) == sound_test.ROUNDS * frames
        assert len(decode_wav((tmp_path / style / "loop.wav").read_bytes())) == frames
        assert {path.stem for path in (tmp_path / style / "stems").iterdir()} == set(result.stems)
        assert (tmp_path / style / "loop.mid").read_bytes() == write_midi(result.loop)


@pytest.mark.parametrize("style_id", list(STYLES))
def test_midi_has_the_tempo_the_tracks_and_the_slides(style_id):
    loop = LOOPS[style_id]()
    midi = MidiFile(file=BytesIO(write_midi(loop)))
    tracks = {track.name: list(track) for track in midi.tracks[1:]}
    tempo = next(message.tempo for message in midi.tracks[0] if message.type == "set_tempo")
    assert round(60_000_000 / tempo) == loop.bpm
    assert {"drums", "808", "pad", "atmosphere", "melody", "counter"} == set(tracks)
    for messages in tracks.values():
        assert sum(message.time for message in messages) == 8 * BAR
        sounding = set()
        for message in messages:
            if message.type == "note_on":
                assert message.note not in sounding
                sounding.add(message.note)
            elif message.type == "note_off":
                sounding.remove(message.note)
        assert not sounding

    bass = tracks["808"]
    assert [(m.control, m.value) for m in bass if m.type == "control_change"] == [
        (101, 0),
        (100, 0),
        (6, 24),
        (38, 0),
    ]
    slides = sum(note.slide for note in loop.tracks["808"])
    assert sum(message.type == "note_on" for message in bass) == len(loop.tracks["808"]) - slides
    assert max(message.pitch for message in bass if message.type == "pitchwheel") > 0


def test_the_sounds_are_cc0_few_and_in_the_manifest():
    manifest = yaml.safe_load((REPO_ROOT / "data" / "manifest.yaml").read_text(encoding="utf-8"))
    entries = [
        each for each in manifest["sources"] if each["name"].startswith("Sonic Pi") or "claps" in each["name"]
    ]
    assert [each["license"] for each in entries] == ["CC0-1.0", "CC0-1.0"]
    audio = [path for each in entries for path in each["files"] if path.endswith((".wav", ".flac"))]
    assert len(audio) == len(list(SOUNDS.glob("*.wav")))
    assert "CC0 1.0 Universal" in (SOUNDS / "LICENSE.txt").read_text(encoding="utf-8")
    assert "Creative Commons 0" in (SOUNDS / "SONIC-PI-README.md").read_text(encoding="utf-8")
    in_git = [*SOUNDS.rglob("*"), *(REPO_ROOT / "worker" / "recorded").rglob("*")]
    assert sum(path.stat().st_size for path in in_git if path.is_file()) < 8_000_000
