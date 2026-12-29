"""The sound test of the rap studio: clean files, variants that change what they name, CC0 sounds only."""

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
from usul_worker.sound_test import TAKES, TEXTURE, render_all, write_sound_test
from usul_worker.sound_test_checks import check_take
from usul_worker.sound_test_loops import LOOPS
from usul_worker.wav import decode_wav


@pytest.fixture(scope="module")
def rendered():
    return render_all()


@pytest.fixture(scope="module", params=list(TAKES))
def checked(request, rendered):
    return request.param, rendered[request.param], check_take(rendered[request.param], TAKES[request.param])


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
    assert values["808_notes_measured"] > 10
    assert values["808_tuning_error_cents_worst"] < 10
    assert values["kick_and_808"]["sum_against_parts_db_worst"] > -4
    assert values["kick_and_808"]["808_against_kick_db_median"] < -3
    assert values["low_end_side_against_mid_db"] < -30


def test_no_pitched_stem_carries_noise_and_texture_is_off(checked):
    take, result, values = checked
    assert max(values["noise_flatness_of_pitched_stems"].values()) < 0.35
    assert "texture" not in TAKES[take].parts
    assert "texture" not in result.stems
    assert TEXTURE not in TAKES[take].parts.values()


def test_the_stems_add_up_to_the_loop_before_the_master(checked):
    take, result, _ = checked
    again = mix.master(mix.total(result.stems), result.drive_db)
    main = result.files[TAKES[take].name]
    np.testing.assert_allclose(main, again * np.abs(main).max() / np.abs(again).max(), atol=1e-9)
    assert max(np.abs(stem).max() for stem in result.stems.values()) < 1


def test_a_variant_changes_only_what_it_names(rendered):
    take, result = TAKES["dark"], rendered["dark"]
    assert set(result.files) == {take.name, *take.variants}
    for name, changes in take.variants.items():
        assert set(result.variant_stems[name]) == set(changes)
        assert not np.array_equal(result.files[name], result.files[take.name])
    support = {"counter", "octave", "pluck"}
    for only in ("counter", "octave", "pluck"):
        assert set(take.variants[f"{2 + ['counter', 'octave', 'pluck'].index(only)}-{only}-only"]) == (
            support - {only}
        )
    assert set(take.variants["5-bell"]) == {"melody"}
    assert set(take.variants["6-alone"]) == support


def test_the_hard_directions_differ(rendered):
    loops = [LOOPS[take]() for take in ("hard-a", "hard-b", "hard-c")]
    for track in ("kick", "808"):
        assert len({tuple((note.tick, note.length) for note in loop.tracks[track]) for loop in loops}) == 3
    motifs = [set(loop.tracks) & {"brass", "strings", "piano"} for loop in loops]
    assert motifs == [{"brass"}, {"strings"}, {"piano"}]


def test_the_files_are_written(rendered, tmp_path):
    write_sound_test(tmp_path, rendered)
    for take_id, result in rendered.items():
        take = TAKES[take_id]
        folder = tmp_path / take.folder
        frames = len(result.files[take.name])
        assert len(decode_wav((folder / f"{take.name}.wav").read_bytes())) == sound_test.ROUNDS * frames
        stems = folder / "stems" if take.folder == "dark" else folder / "stems" / take.name
        assert {path.stem for path in stems.iterdir()} == set(result.stems)
        assert (folder / f"{take.name}.mid").read_bytes() == write_midi(result.loop)


@pytest.mark.parametrize("take_id", list(TAKES))
def test_midi_has_the_tempo_the_tracks_and_the_slides(take_id):
    loop = LOOPS[take_id]()
    midi = MidiFile(file=BytesIO(write_midi(loop)))
    tracks = {track.name: list(track) for track in midi.tracks[1:]}
    tempo = next(message.tempo for message in midi.tracks[0] if message.type == "set_tempo")
    assert round(60_000_000 / tempo) == loop.bpm
    pitched = set(loop.tracks) - {"kick", "snare", "hats", "percussion", "groan", "growl"}
    assert set(tracks) == {"drums", *pitched}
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
    assert sum(path.stat().st_size for path in in_git if path.is_file()) < 18_000_000
