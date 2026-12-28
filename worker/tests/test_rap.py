"""The rhythm generator of the rap studio: reproducible, in key, in range, and different from seed to seed."""

from dataclasses import replace
from itertools import combinations, pairwise

import numpy as np
import pytest

from usul_worker.beat.rap import BARS, SNARE_STEP, TONICS, generate
from usul_worker.beat.song import BAR, STEP
from usul_worker.engine import mix, synth
from usul_worker.style_file import STYLES_DIR, load_style, parse_style
from usul_worker.style_render import harmony, render_seeds, take_of, write_seeds
from usul_worker.wav import decode_wav

STYLE_ID = "dark-atmos-draft"
HARMONIC_MINOR = {0, 2, 3, 5, 7, 8, 11}


@pytest.fixture(scope="module")
def style():
    return load_style(STYLE_ID)


@pytest.fixture(scope="module")
def beats(style):
    return [generate(style, seed) for seed in range(200)]


def test_a_seed_always_gives_the_same_beat(style):
    assert generate(style, 7) == generate(style, 7)
    assert generate(style, 7).tracks != generate(style, 8).tracks


def test_every_decision_has_its_own_stream(style):
    """Other rolls move the hats and nothing else."""
    drums = replace(style.drums, rolls=style.drums.rolls[::-1])
    changed = replace(style, drums=drums)
    for seed in range(20):
        before, after = generate(style, seed), generate(changed, seed)
        for track in ("kick", "snare", "percussion", "808"):
            assert before.tracks[track] == after.tracks[track]
        assert (before.bpm, before.tonic, before.sounds) == (after.bpm, after.tonic, after.sounds)


def rhythm(beat) -> set:
    return {
        (note.tick, note.lane or track) for track in ("kick", "808", "hats") for note in beat.tracks[track]
    }


def test_two_seeds_are_told_apart(beats):
    """The proxy of the design for phase 2: of key, tempo, rhythm and sounds at least three differ.

    Chords and motifs are the other two criteria of the design. They are the same until phase 3.
    """
    rhythms = [rhythm(beat) for beat in beats]
    clearly, identical, pairs = 0, 0, 0
    for (i, first), (j, second) in combinations(enumerate(beats), 2):
        shared = len(rhythms[i] & rhythms[j]) / len(rhythms[i] | rhythms[j])
        differences = (
            first.tonic != second.tonic,
            abs(first.bpm - second.bpm) >= 3,
            1 - shared > 0.4,
            sum(first.sounds[kind] != second.sounds[kind] for kind in first.sounds) >= 2,
        )
        clearly += sum(differences) >= 3
        identical += rhythms[i] == rhythms[j]
        pairs += 1
    assert clearly / pairs >= 0.95
    assert identical == 0


def test_every_beat_is_in_key_in_range_and_has_its_backbeat(style, beats):
    low, high = style.bass.range
    for beat in beats:
        scale = {(beat.tonic + step) % 12 for step in HARMONIC_MINOR}
        assert style.tempo[0] <= beat.bpm <= style.tempo[1]
        assert {note.tick // BAR for note in beat.tracks["kick"]} == set(range(BARS))
        backbeat = {bar * BAR + SNARE_STEP * STEP for bar in range(BARS)}
        for lane in ("snare", "clap"):
            assert backbeat <= {note.tick for note in beat.tracks["snare"] if note.lane == lane}
        # No roll covers the backbeat.
        for tick in backbeat:
            covering = [n for n in beat.tracks["hats"] if tick <= n.tick < tick + STEP]
            assert len(covering) <= 1

        bass = beat.tracks["808"]
        assert all(low <= note.pitch <= high + 12 and note.pitch % 12 in scale for note in bass)
        assert all(note.length > 0 and note.tick + note.length <= BARS * BAR for note in bass)
        assert all(one.tick + one.length <= other.tick for one, other in pairwise(bass))
        for one, other in pairwise(bass):
            assert not other.slide or one.tick + one.length == other.tick
        for notes in harmony(beat.tonic).values():
            assert all(note.pitch % 12 in scale for note in notes)


def test_the_seeds_use_every_key_and_every_sound(style, beats):
    assert {beat.tonic for beat in beats} == set(range(len(TONICS)))
    assert {beat.bpm for beat in beats} == set(range(style.tempo[0], style.tempo[1] + 1))
    for kind, ids in style.sounds.items():
        assert {beat.sounds[kind] for beat in beats} == set(ids)
    for kind in ("kick", "snare", "hat"):
        for name in style.sounds[kind]:
            assert np.abs(synth.synth_drum(name)).max() > 0.5
    assert any(note.slide for beat in beats for note in beat.tracks["808"])


def test_a_seed_without_snaps_has_no_percussion_stem(style, beats):
    quiet = next(beat for beat in beats if not beat.tracks["percussion"])
    assert "percussion" not in take_of(quiet, style).parts


def test_a_wrong_style_file_is_refused(tmp_path, style):
    text = (STYLES_DIR / f"{STYLE_ID}.yaml").read_text(encoding="utf-8")
    (tmp_path / "schema").mkdir()
    schema = (STYLES_DIR / "schema" / "style.v1.schema.json").read_text(encoding="utf-8")
    (tmp_path / "schema" / "style.v1.schema.json").write_text(schema, encoding="utf-8")
    for wrong in (text.replace("min: 136", "min: 160"), text.replace("warm-hard: {", "warm-soft: {")):
        (tmp_path / f"{STYLE_ID}.yaml").write_text(wrong, encoding="utf-8")
        with pytest.raises(ValueError):
            load_style(STYLE_ID, tmp_path)
    with pytest.raises(ValueError):
        parse_style({"id": "another"}, STYLE_ID)


def test_rendered_seeds_are_clean_and_equally_loud(style):
    rendered = render_seeds(style, [1, 2])
    audio = [each.rendered.files[each.take.name] for each in rendered] + [each.rhythm for each in rendered]
    levels = [mix.measured(each) for each in audio]
    assert max(levels) - min(levels) < 0.05
    for samples in audio:
        assert np.abs(samples).max() < 10 ** (-1 / 20)
        assert np.abs(samples[0] - samples[-1]).max() < 0.1


def test_the_files_of_a_seed_are_written(tmp_path, style):
    text = write_seeds(tmp_path, style, [3])
    assert "808_tuning_error_cents_worst" in text
    names = {path.name for path in tmp_path.iterdir()}
    assert names == {"seed-3.wav", "seed-3-rhythm.wav", "seed-3.mid", "seeds.json", "measurements.txt"}
    full = decode_wav((tmp_path / "seed-3.wav").read_bytes())
    assert len(full) == len(decode_wav((tmp_path / "seed-3-rhythm.wav").read_bytes()))
