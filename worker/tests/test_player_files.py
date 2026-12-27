"""The files for a darbuka player: blind comparison and click tracks.

No test spells out which letter belongs to which candidate.
"""

import shutil
from dataclasses import replace
from fractions import Fraction

import numpy as np
import pytest
from beats import DARBUKA, ROMAN, USULS

from usul_worker.beat.generate import plain_beat
from usul_worker.beat.model import Role, Stroke, Tempo, TempoUnit
from usul_worker.cli import main
from usul_worker.comparison import blind_candidates, candidates
from usul_worker.config import REPO_ROOT
from usul_worker.player_files import ANSWER_SHEET_SOURCE
from usul_worker.usul_template import USUL_DIR, UsulTemplateError, load_usul, playable_usuls
from usul_worker.wav import decode_wav

COMPARISON = [f"{label}_{bpm}.wav" for label in "ABC" for bpm in (80, 110)]
CLICKS = {
    "klik_roman98_80.wav": 128.25,  # 2 + 36 bars of 3.375 s
    "klik_roman98_100.wav": 126.9,  # 2 + 45 bars of 2.7 s
    "klik_roman98_120.wav": 126.0,  # 2 + 54 bars of 2.25 s
    "klik_roman98_140.wav": Fraction(65 * 27, 14),  # 2 + 63 bars of 27/14 s
    "klik_maksum44_75.wav": 128.0,  # 2 + 38 bars of 3.2 s
    "klik_maksum44_95.wav": Fraction(50 * 48, 19),  # 2 + 48 bars of 48/19 s
    "klik_maksum44_120.wav": 124.0,  # 2 + 60 bars of 2 s
    "klik_maksum44_150.wav": 123.2,  # 2 + 75 bars of 1.6 s
}
# Seconds from the start of a bar to counts 3 and 5.
COUNT_3 = {80: 0.75, 110: 60 / 110}


@pytest.fixture(scope="module")
def folder(tmp_path_factory, kit_dir):
    """One run of the command. The click tracks are large, so they are deleted at the end."""
    directory = tmp_path_factory.mktemp("player")
    assert main(["player-files", "--kit", str(kit_dir), "--out", str(directory)]) == 0
    yield directory
    shutil.rmtree(directory)


def comparison(folder, name):
    return decode_wav((folder / "1-karsilastirma" / name).read_bytes())


# Candidates


def test_candidates_differ_only_on_strokes_3_and_5():
    roman = USULS[ROMAN]
    pairs = set()
    for candidate in candidates(roman):
        strokes = {anchor.step // 2 + 1: anchor.stroke for anchor in candidate.usul.anchors}
        pairs.add((strokes.pop(3), strokes.pop(5)))
        assert strokes == {1: Stroke.DUM, 7: Stroke.TEK, 8: Stroke.TEK}
        assert [(a.step, a.accent) for a in candidate.usul.anchors] == [
            (a.step, a.accent) for a in roman.anchors
        ]
        same = replace(candidate.usul, id=roman.id, name=roman.name, anchors=roman.anchors)
        assert same == roman
    assert pairs == {
        (Stroke.DUM, Stroke.TEK),
        (Stroke.TEK, Stroke.DUM),
        (Stroke.DUM, Stroke.DUM),
    }


def test_played_candidates_differ_only_on_strokes_3_and_5():
    played = [
        plain_beat(candidate.usul, Tempo(110, TempoUnit.QUARTER), 8).pattern.events
        for candidate in candidates(USULS[ROMAN])
    ]
    for events in zip(*played, strict=True):
        count = events[0].grid_tick % 2160 // 240 + 1
        assert len({replace(event, stroke=Stroke.DUM) for event in events}) == 1
        assert (len({event.stroke for event in events}) == 1) == (count not in (3, 5))


@pytest.mark.parametrize("usul_id", [ROMAN, DARBUKA])
def test_plain_beat_has_only_anchors_on_the_grid(usul_id):
    usul = USULS[usul_id]
    beat = plain_beat(usul, Tempo(110, TempoUnit.QUARTER), 6)
    assert beat.groove_model == "straight"
    assert beat.pattern.total_ticks == 6 * usul.bar_ticks
    assert [(event.tick, event.stroke) for event in beat.pattern.events] == [
        (bar * usul.bar_ticks + anchor.step * usul.step_ticks, anchor.stroke)
        for bar in range(6)
        for anchor in usul.anchors
    ]
    assert {(event.role, event.offset) for event in beat.pattern.events} == {(Role.ANCHOR, 0)}


def test_candidates_are_not_in_the_catalog(tmp_path, capsys):
    assert playable_usuls() == [DARBUKA, ROMAN]
    assert not [path for path in USUL_DIR.rglob("*") if "candidate" in path.name]
    for candidate in candidates(USULS[ROMAN]):
        with pytest.raises(UsulTemplateError, match="unknown usul"):
            load_usul(candidate.usul.id)
        command = ["generate", "--usul", candidate.usul.id, "--tempo", "110", "--tempo-unit", "quarter"]
        assert main([*command, "--seed", "1", "--out", str(tmp_path)]) == 1


def test_letters_are_shuffled_and_stay_the_same():
    roman = USULS[ROMAN]
    labelled = blind_candidates(roman)
    assert list(labelled) == ["A", "B", "C"]
    assert sorted(c.usul.id for c in labelled.values()) == sorted(c.usul.id for c in candidates(roman))
    assert (tuple(labelled.values()) != candidates(roman)) is True
    assert (labelled == blind_candidates(roman)) is True


# Comparison files


def test_only_these_files_are_written(folder):
    assert sorted(path.name for path in folder.iterdir()) == [
        "1-karsilastirma",
        "2-klik",
        "answer-key-do-not-send.txt",
    ]
    assert {path.name for path in (folder / "1-karsilastirma").iterdir()} == {
        *COMPARISON,
        "dort-dort_95.wav",
        "cevap-formu.txt",
    }
    assert {path.name for path in (folder / "2-klik").iterdir()} == set(CLICKS)


def test_comparison_durations_are_exact(folder):
    for name in COMPARISON:
        bars, bpm = (6, 80) if "_80" in name else (8, 110)
        assert len(comparison(folder, name)) == round(Fraction(bars * 9 * 30 * 44100, bpm)), name
    assert len(comparison(folder, "dort-dort_95.wav")) == round(Fraction(8 * 4 * 60 * 44100, 95))


@pytest.mark.parametrize("bpm", [80, 110])
def test_audio_is_identical_until_stroke_3_of_every_bar(folder, bpm):
    """Level and sound of the shared strokes are the same, so they give no hint."""
    files = [comparison(folder, f"{label}_{bpm}.wav") for label in "ABC"]
    bar_seconds = 4.5 * 60 / bpm
    for bar in range(6 if bpm == 80 else 8):
        start = round(bar * bar_seconds * 44100) + 1
        end = round((bar * bar_seconds + COUNT_3[bpm]) * 44100) - 1
        assert (files[0][start:end] == files[1][start:end]).all()
        assert (files[0][start:end] == files[2][start:end]).all()
    assert len({audio.tobytes() for audio in files}) == 3


@pytest.mark.parametrize("bpm", [80, 110])
def test_answer_key_matches_the_audio(folder, bpm):
    """Finds the dums by their energy below 250 Hz, without using the code that made the files."""
    text = (folder / "answer-key-do-not-send.txt").read_text(encoding="utf-8")
    key = dict(line.split(": ", 1) for line in text.splitlines() if line[:3] in ("A: ", "B: ", "C: "))
    matches = []
    for label in "ABC":
        audio = comparison(folder, f"{label}_{bpm}.wav").mean(axis=1)
        heard = []
        for count in (3, 5):
            start = round((count - 1) * 30 / bpm * 44100)
            spectrum = np.abs(np.fft.rfft(audio[start : start + 6000])) ** 2
            low = spectrum[: round(250 * 6000 / 44100)].sum()
            heard.append(f"{'dum' if low > 0.5 * spectrum.sum() else 'tek'} on {count}")
        matches.append(key[label] == ", ".join(heard))
    assert all(matches)


def test_texts_for_the_player_name_the_files_and_give_nothing_away(folder):
    sheet = (folder / "1-karsilastirma" / "cevap-formu.txt").read_text(encoding="utf-8-sig")
    assert sheet == ANSWER_SHEET_SOURCE.read_text(encoding="utf-8")
    assert "dort-dort_95.wav" in sheet
    assert len(sheet.splitlines()) <= 60, "one page"
    guide = (REPO_ROOT / "docs" / "data" / "darbuka-recording-guide.md").read_text(encoding="utf-8")
    assert all(f"`{name}`" in guide for name in CLICKS)
    for hint in ("ikinci düm", "3. sekizlik", "5. sekizlik", "Evfer"):
        assert hint not in sheet + guide


def test_output_does_not_print_the_key_and_keeps_changed_texts(folder, kit_dir, capsys):
    command = ["player-files", "--kit", str(kit_dir), "--out", str(folder)]
    key = folder / "answer-key-do-not-send.txt"
    text = key.read_text(encoding="utf-8")
    sheet = folder / "1-karsilastirma" / "cevap-formu.txt"
    empty = sheet.read_text(encoding="utf-8")
    sheet.write_text(empty.replace("[ ] A", "[x] A", 1), encoding="utf-8", newline="\n")
    try:
        assert main(command) == 1
        assert "was changed" in capsys.readouterr().err
        assert "[x] A" in sheet.read_text(encoding="utf-8")
    finally:
        sheet.write_text(empty, encoding="utf-8", newline="\n")
    assert main(command) == 0
    output = capsys.readouterr().out
    assert not [word for word in ("dum", "tek") if word in output]
    assert (key.read_text(encoding="utf-8") == text) is True


# Click tracks


@pytest.mark.parametrize("name", CLICKS)
def test_click_track(folder, name):
    """Reads the file and finds every click in it."""
    track = decode_wav((folder / "2-klik" / name).read_bytes())
    assert track.shape == (round(CLICKS[name] * 44100), 1)

    _, rhythm, tempo = name.removesuffix(".wav").split("_")
    bpm = int(tempo)
    quarters_per_click, levels = {
        "roman98": (Fraction(1, 2), [0.9, 0.3, 0.6, 0.3, 0.6, 0.3, 0.6, 0.3, 0.3]),
        "maksum44": (Fraction(1), [0.9, 0.3, 0.6, 0.3]),
    }[rhythm]

    loud = np.flatnonzero(np.abs(track[:, 0]) > 0.01)
    starts = loud[np.diff(loud, prepend=-44100) > 4410]
    seconds = quarters_per_click * 60 / bpm
    assert len(starts) % len(levels) == 0
    assert starts.tolist() == [round(index * seconds * 44100) for index in range(len(starts))]
    assert round(len(starts) * seconds * 44100) == len(track)
    assert track[starts, 0] == pytest.approx(np.tile(levels, len(starts) // len(levels)), abs=1e-6)

    bar = seconds * len(levels)
    playing = len(starts) * seconds - 2 * bar
    assert 120 <= playing < 120 + bar
