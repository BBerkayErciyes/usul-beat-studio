"""The rhythm generator of the rap studio: reproducible, in key, in range, with its backbeat."""

from dataclasses import replace
from itertools import pairwise

import pytest

from usul_worker.beat.rap import BARS, SCALES, TONICS, generate, groove_of
from usul_worker.beat.song import BAR, STEP
from usul_worker.style_file import STYLES_DIR, load_style, parse_style

STYLE_IDS = ("dark-atmos-draft", "hard-weight-draft")


@pytest.fixture(scope="module", params=STYLE_IDS)
def style(request):
    return load_style(request.param)


@pytest.fixture(scope="module")
def beats(style):
    return [generate(style, seed) for seed in range(200)]


def test_a_seed_always_gives_the_same_beat(style):
    assert generate(style, 7) == generate(style, 7)
    assert generate(style, 7).tracks != generate(style, 8).tracks


def test_seeds_that_follow_each_other_never_share_a_groove(style):
    count = len(style.grooves)
    for first in range(20):
        assert len({groove_of(style, seed) for seed in range(first, first + count)}) == count
    assert all(groove_of(style, seed, switched=True) != groove_of(style, seed) for seed in range(20))


def test_every_decision_has_its_own_stream(style):
    """Other rolls move the hats and nothing else."""
    grooves = {name: replace(each, rolls=each.rolls[::-1]) for name, each in style.grooves.items()}
    changed = replace(style, grooves=grooves)
    for seed in range(20):
        before, after = generate(style, seed), generate(changed, seed)
        for track in ("kick", "snare", "percussion", "808"):
            assert before.tracks[track] == after.tracks[track]
        assert (before.bpm, before.tonic, before.sounds) == (after.bpm, after.tonic, after.sounds)


def test_another_block_keeps_groove_and_sounds(style):
    for seed in range(20):
        first, other = generate(style, seed), generate(style, seed, block=1)
        assert (first.groove, first.sounds, first.bpm, first.tonic) == (
            other.groove,
            other.sounds,
            other.bpm,
            other.tonic,
        )
    assert any(generate(style, s).tracks != generate(style, s, block=1).tracks for s in range(5))


def test_every_beat_is_in_key_in_range_and_has_its_backbeat(style, beats):
    low, high = style.bass_range
    for beat in beats:
        groove = style.grooves[beat.groove]
        scale = {(beat.tonic + step) % 12 for step in SCALES[style.mode]}
        assert style.tempo[0] <= beat.bpm <= style.tempo[1]
        assert {note.tick // BAR for note in beat.tracks["kick"]} == set(range(BARS))
        backbeat = {bar * BAR + int(step) * STEP for bar in range(BARS) for step in groove.backbeat[bar % 2]}
        for lane in groove.backbeat_lanes:
            assert backbeat <= {note.tick for note in beat.tracks["snare"] if note.lane == lane}
        # No roll covers the backbeat.
        for tick in backbeat:
            covering = [n for n in beat.tracks["hats"] if tick <= n.tick < tick + STEP and n.length < STEP]
            assert len(covering) <= 1

        bass = beat.tracks["808"]
        assert bass
        assert all(low <= note.pitch <= high + 12 and note.pitch % 12 in scale for note in bass)
        assert all(note.length > 0 and note.tick + note.length <= BARS * BAR for note in bass)
        assert all(one.tick + one.length <= other.tick for one, other in pairwise(bass))
        for one, other in pairwise(bass):
            assert not other.slide or one.tick + one.length == other.tick


def test_the_seeds_use_every_groove_key_and_tempo(style, beats):
    assert {beat.groove for beat in beats} == set(style.grooves)
    assert {beat.tonic for beat in beats} == set(range(len(TONICS)))
    assert {beat.bpm for beat in beats} == set(range(style.tempo[0], style.tempo[1] + 1))
    assert any(note.slide for beat in beats for note in beat.tracks["808"])


def test_a_wrong_style_file_is_refused(tmp_path):
    name = "dark-atmos-draft"
    text = (STYLES_DIR / f"{name}.yaml").read_text(encoding="utf-8")
    (tmp_path / "schema").mkdir()
    schema = (STYLES_DIR / "schema" / "style.v1.schema.json").read_text(encoding="utf-8")
    (tmp_path / "schema" / "style.v1.schema.json").write_text(schema, encoding="utf-8")
    for wrong in (
        text.replace("min: 136", "min: 160"),
        text.replace("warm-hard: {", "warm-soft: {"),
        text.replace("{ section: outro,", "{ section: ending,"),
    ):
        assert wrong != text
        (tmp_path / f"{name}.yaml").write_text(wrong, encoding="utf-8")
        with pytest.raises(ValueError):
            load_style(name, tmp_path)
    with pytest.raises(ValueError):
        parse_style({"id": "another"}, name)
