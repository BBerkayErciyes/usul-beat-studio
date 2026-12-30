"""Rhythms differ where an ear notices it, can be chosen, and leave everything else alone."""

from collections import Counter
from itertools import combinations

import pytest

from usul_worker.beat.arrange import LENGTHS, compose
from usul_worker.beat.choice import song_with
from usul_worker.beat.rap import BARS, DRUMS, RHYTHM, generate, groove_of
from usul_worker.beat.song import BAR, STEP
from usul_worker.style_file import OFFERED, load_style

STYLES = {style_id: load_style(style_id) for style_id in OFFERED}
WRITTEN = [style_id for style_id, style in STYLES.items() if style.writing]
SEEDS = range(1, 61)


def apart(first, second) -> float:
    return 1 - len(first & second) / len(first | second) if first | second else 0.0


def places(notes, least=0):
    return {round(note.tick / 20) for note in notes if note.velocity >= least}


def new_grooves(style):
    return [name for name, groove in style.grooves.items() if groove.form]


@pytest.mark.parametrize("style_id", OFFERED)
def test_new_grooves_differ_in_the_snare_or_in_kick_and_808(style_id):
    style = STYLES[style_id]
    beats = {name: generate(style, 5, rhythm=name).tracks for name in new_grooves(style)}
    assert len(beats) >= 6
    for (name, a), (other, b) in combinations(beats.items(), 2):
        snare = apart(places(a["snare"], 100), places(b["snare"], 100))
        low = min(apart(places(a[track]), places(b[track])) for track in ("kick", "808"))
        assert snare >= 0.35 or low >= 0.4, (name, other, snare, low)


@pytest.mark.parametrize("style_id", OFFERED)
def test_swing_brings_no_kick_right_beside_the_snare(style_id):
    """A swung kick within 95 ms of a loud snare is heard as a snare that is off."""
    style = STYLES[style_id]
    for name, groove in style.grooves.items():
        if not groove.swing:
            continue
        close = bars = 0
        for seed in range(1, 9):
            song = compose(style, seed, rhythm=name)
            near = 0.095 / song.flat().seconds_per_tick
            for part in song.parts:
                if part.beat.groove == name:
                    bars += part.section.bars
                    kicks = [note.tick for note in part.tracks.get("kick", ())]
                    loud = {note.tick for note in part.tracks.get("snare", ()) if note.velocity >= 110}
                    close += sum(0 < abs(kick - snare) < near for kick in kicks for snare in loud)
        assert close <= 0.05 * bars, name


@pytest.mark.parametrize("style_id", WRITTEN)
def test_seeds_do_not_share_one_backbeat(style_id):
    style = STYLES[style_id]
    grooves = [style.grooves[generate(style, seed).groove] for seed in SEEDS]
    found = Counter(groove.backbeat for groove in grooves)
    if style_id == "drill-draft":  # The late second backbeat is what makes it drill. It is answered.
        assert all(8 in groove.backbeat[0] and 12 in groove.backbeat[1] for groove in grooves[3:])
        assert len({(groove.backbeat, groove.answer) for groove in grooves}) >= 8
    else:
        assert len(found) >= 5
        assert max(found.values()) <= 0.4 * len(grooves)


@pytest.mark.parametrize("style_id", OFFERED)
def test_a_new_groove_does_not_repeat_two_bars_all_the_time(style_id):
    style = STYLES[style_id]
    for name in new_grooves(style):
        tracks = generate(style, 3, rhythm=name).tracks
        bars = [
            frozenset(
                (track, note.tick - pair * 2 * BAR)
                for track in RHYTHM
                for note in tracks[track]
                if pair == note.tick // (2 * BAR)
            )
            for pair in range(BARS // 2)
        ]
        assert max(apart(bars[0], bar) for bar in bars[1:3]) > 0.2, name


@pytest.mark.parametrize("style_id", OFFERED)
def test_a_chosen_rhythm_changes_drums_and_808_only(style_id):
    style = STYLES[style_id]
    for number, name in enumerate(style.grooves):
        seed = 1 + number % 5
        plain, chosen = compose(style, seed), song_with(style, seed, "2min", {"rhythm": name})
        assert chosen.beat.groove == name
        for field in ("bpm", "tonic", "mode", "sounds", "colour"):
            assert getattr(chosen.beat, field) == getattr(plain.beat, field)
        assert (chosen.pad, chosen.motif, chosen.bars) == (plain.pad, plain.motif, plain.bars)
        for old, new in zip(plain.parts, chosen.parts, strict=True):
            assert (old.name, old.start_bar, old.entry) == (new.name, new.start_bar, new.entry)
            music = set(old.tracks) - set(RHYTHM)
            assert music == set(new.tracks) - set(RHYTHM)
            for track in music:  # Swing moves the notes of the music along, by less than a step.
                pairs = list(zip(old.tracks[track], new.tracks[track], strict=True))
                assert all(a.pitch == b.pitch and abs(a.tick - b.tick) < STEP / 2 for a, b in pairs)


@pytest.mark.parametrize("style_id", OFFERED)
def test_choosing_what_the_seed_gives_changes_nothing(style_id):
    style = STYLES[style_id]
    for seed in range(1, 9):
        assert song_with(style, seed, "2min", {"rhythm": groove_of(style, seed)}) == compose(style, seed)


@pytest.mark.parametrize("style_id", OFFERED)
def test_every_rhythm_makes_songs_of_every_length(style_id):
    style = STYLES[style_id]
    for name in style.grooves:
        for length in LENGTHS:
            for part in compose(style, 4, length, rhythm=name).parts:
                end = part.section.bars * BAR
                assert all(0 <= note.tick < end for notes in part.tracks.values() for note in notes), name
                for track in (*DRUMS, "808"):
                    ticks = [(note.tick, note.lane, note.pitch) for note in part.tracks.get(track, ())]
                    assert len(ticks) == len(set(ticks)), (name, part.name, track)


def test_a_verse_can_have_another_groove_with_the_same_sounds():
    style = STYLES["dark-atmos-draft"]
    parts = {part.name: part for part in compose(style, 2, rhythm="double_time").parts}
    assert parts["hook"].beat.groove == "double_time"
    assert parts["verse"].beat.groove == "slow_motion"
    assert parts["hook"].beat.sounds == parts["verse"].beat.sounds


def test_approved_styles_are_given_their_old_grooves_only():
    for style_id in set(OFFERED) - set(WRITTEN):
        style = STYLES[style_id]
        assert set(style.auto) == set(style.grooves) - set(new_grooves(style))


@pytest.mark.parametrize("style_id", OFFERED)
def test_no_style_plays_crackle_unless_it_is_chosen(style_id):
    style = STYLES[style_id]
    for seed in range(1, 21):
        assert not any("vinyl" in part.tracks for part in compose(style, seed).parts)
    assert "vinyl" in song_with(style, 1, "loop", {"texture": "vinyl"}).parts[0].tracks
