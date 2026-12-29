"""Styles whose music is written from the seed: seeds differ in more than their sounds, the notes fit."""

from itertools import combinations, pairwise

import numpy as np
import pytest
from mido import MidiFile

from usul_worker.beat.arrange import compose
from usul_worker.beat.rap import generate
from usul_worker.beat.song import BAR, STEP
from usul_worker.beat.writing import SCALES, longest_repeat, written_for
from usul_worker.engine import instruments, synth
from usul_worker.engine.dsp import SR
from usul_worker.song_midi import write_midi
from usul_worker.style_file import OFFERED, load_style

WRITTEN = [style_id for style_id in OFFERED if load_style(style_id).writing]
APPROVED = [style_id for style_id in OFFERED if style_id not in WRITTEN]
SEEDS = range(1, 61)


@pytest.fixture(scope="module", params=WRITTEN)
def style(request):
    return load_style(request.param)


def lead(style, seed):
    return compose(style, seed, "loop").parts[0].tracks["lead"]


def aspects(style, seed):
    """What a listener could tell two songs apart by, without the drums."""
    written = written_for(style, seed)
    music = written.music["main"]
    motif = music.motifs[0]
    return {
        "chords": (written.mode, written.chord_roots),
        "mode": written.mode,
        "instrument": music.instruments["lead"],
        "rhythm": {(bar % 2, step) for bar, step, *_ in motif},
        "shape": tuple(np.sign(b[3] - a[3]) for a, b in pairwise(motif)),
        "key": generate(style, seed).tonic,
    }


def different(first, second):
    shared = len(first["rhythm"] & second["rhythm"]) / len(first["rhythm"] | second["rhythm"])
    return sum(
        (
            first["chords"] != second["chords"],
            first["mode"] != second["mode"],
            first["instrument"] != second["instrument"],
            shared < 0.6,
            first["shape"] != second["shape"],
            first["key"] != second["key"],
        )
    )


def test_there_are_four_written_styles_and_three_approved_ones():
    assert len(WRITTEN) == 4
    assert len(APPROVED) == 3


@pytest.mark.parametrize("style_id", APPROVED)
def test_an_approved_style_is_not_written_again(style_id):
    style = load_style(style_id)
    assert written_for(style, 5) is style


def test_two_seeds_differ_in_more_than_their_sounds(style):
    heard = [aspects(style, seed) for seed in SEEDS]
    counts = [different(a, b) for a, b in combinations(heard, 2)]
    assert np.mean([count >= 4 for count in counts]) > 0.85
    assert min(counts) >= 1
    # The next seed is the one that is tried next. The seeds that were heard are dealt from their own cards.
    count = len(style.heard.seeds)
    for first, second in (*pairwise(heard[:count]), *pairwise(heard[count:])):
        assert first["instrument"] != second["instrument"]
        assert first["chords"] != second["chords"]


def test_the_seeds_use_what_the_style_offers(style):
    heard = [aspects(style, seed) for seed in SEEDS]
    assert {each["instrument"] for each in heard} == {each.lead for each in style.writing.palettes}
    assert len({each["key"] for each in heard}) >= 8
    assert len({each["mode"] for each in heard}) >= 3
    assert len({each["shape"] for each in heard}) >= 45
    assert {generate(style, s).groove for s in SEEDS if s not in style.heard.seeds} == set(style.auto)


def test_no_pitch_is_played_three_times_in_a_row(style):
    for seed in SEEDS:
        for motif in written_for(style, seed).music["main"].motifs:
            assert longest_repeat(motif) <= 2, seed


def test_no_lead_plays_the_threes_of_its_own_echo(style):
    """Notes on 0, 3 and 6 and an echo after three steps are what made the first songs sound alike."""
    for each in style.writing.palettes:
        if (echo := instruments.INSTRUMENTS[each.lead].echo) is None or echo.beats != 0.75:
            continue
        for name in each.rhythms or style.writing.rhythms:
            assert not {0, 3, 6} <= {step for step, _ in style.writing.rhythms[name]}, (each.lead, name)


def test_every_note_is_in_the_scale_and_in_reach(style):
    for seed in SEEDS:
        beat = generate(style, seed)
        written = written_for(style, seed)
        scale = {(beat.tonic + step) % 12 for step in SCALES[written.mode]}
        part = compose(style, seed, "loop").parts[0].tracks
        chords = {note.pitch % 12 for track in ("pad", "keys") for note in part.get(track, ())}
        for note in lead(style, seed):
            assert note.pitch % 12 in scale | chords, seed
            assert 40 <= note.pitch <= 96, (seed, note.pitch)


def test_songs_last_about_as_long_as_asked(style):
    for length, seconds in (("2min", 120), ("3min", 180), ("4min", 240)):
        for seed in range(1, 25):
            song = compose(style, seed, length)
            lasts = song.bars * BAR * song.flat().seconds_per_tick
            assert abs(lasts - seconds) <= 0.15 * seconds, (length, seed, lasts)


def test_the_tempo_ranges_and_backbeats_tell_the_styles_apart():
    ranges = {style_id: load_style(style_id).tempo for style_id in WRITTEN}
    assert ranges["boom-bap-draft"][1] < min(r[0] for name, r in ranges.items() if name != "boom-bap-draft")
    boom, drill = load_style("boom-bap-draft"), load_style("drill-draft")
    assert all(g.rolls_per_loop == (0, 0) for g in boom.grooves.values())
    assert {name for name, g in boom.grooves.items() if not g.swing} == {"triplets"}
    assert all(g.bass.figures for g in boom.grooves.values())
    for seed in range(1, 21):
        assert not any(note.slide for note in generate(boom, seed).tracks["808"])
        assert any(note.slide for note in generate(drill, seed).tracks["808"])


def test_swing_moves_the_second_sixteenth_only():
    style = load_style("boom-bap-draft")
    offsets = {
        note.tick % (2 * STEP)
        for seed in range(1, 6)
        for note in compose(style, seed, "loop").parts[0].tracks["hats"]
    }
    assert 0 in offsets
    assert STEP not in offsets
    assert any(STEP < offset < 1.5 * STEP for offset in offsets)


def test_a_song_becomes_midi_with_its_lines(style):
    from io import BytesIO

    for seed in range(1, 13):
        song = compose(style, seed, "2min")
        midi = MidiFile(file=BytesIO(write_midi(song.flat())))
        names = {track.name for track in midi.tracks}
        assert {"drums", "808", "lead"} <= names, seed


def test_every_instrument_is_in_tune_starts_and_ends_in_silence():
    for name, instrument in instruments.INSTRUMENTS.items():
        tone = instrument.tone(instrument.middle, 0.5)
        assert np.abs(tone[:3]).max() < 0.02, name
        assert np.abs(tone[-20:]).max() < 0.001, name
        mono = tone.mean(axis=1) if tone.ndim == 2 else tone
        mono = mono[int(0.03 * SR) : int(0.6 * SR)]
        size = 1 << 19
        level = np.abs(np.fft.rfft(mono * np.hanning(len(mono)), size))
        hz = np.fft.rfftfreq(size, 1 / SR)
        found = []
        for harmonic in (1, 2):
            wanted = 440 * 2 ** ((instrument.middle - 69) / 12) * harmonic
            near = np.where((hz > wanted * 0.97) & (hz < wanted * 1.03), level, 0)
            found.append((near.max(), 1200 * np.log2(hz[near.argmax()] / wanted)))
        assert abs(max(found)[1]) < 15, name


def test_a_recorded_drum_does_not_take_the_name_of_a_computed_one():
    # Any other clap-... is computed with noise of its own, so the claps are named here.
    computed = {*synth.KICKS, *synth.SNARES, *synth.CLAPS, *synth.HATS, "clap-1", "clap-2", "clap-wide"}
    assert not computed & instruments.RECORDED_DRUMS


def test_every_sound_that_a_style_names_exists(style):
    for each in style.writing.palettes:
        for name in filter(None, (each.lead, each.keys, each.second)):
            assert name in instruments.INSTRUMENTS
        assert not each.pad or each.pad in instruments.PADS or each.pad in ("pad-warm", "pad-choir")
    for groove in style.grooves.values():
        for lane, names in groove.sounds.items():
            for name in names:
                if lane == "808":
                    assert name in style.bass_patches
                else:
                    assert np.abs(instruments.drum(name)).max() > 0.5
