import json
from hashlib import sha256

import pytest
from beats import ROMAN

from usul_worker.cli import main
from usul_worker.midi import read_notes
from usul_worker.wav import decode_wav

ONE = ["generate", "--usul", ROMAN, "--tempo", "240", "--tempo-unit", "eighth", "--seed", "9"]


def test_generate_writes_three_matching_files(tmp_path, kit_dir, capsys):
    assert main([*ONE, "--name", "beat", "--kit", str(kit_dir), "--out", str(tmp_path)]) == 0
    assert "no musician has verified" in capsys.readouterr().out
    midi, wav = (tmp_path / "beat.mid").read_bytes(), (tmp_path / "beat.wav").read_bytes()
    metadata = json.loads((tmp_path / "beat.json").read_text(encoding="utf-8"))

    assert metadata["generator_version"] == "rule-v1"
    assert metadata["parameters"] == {
        "usul": ROMAN,
        "tempo": {"bpm": 240, "unit": "eighth"},
        "seed": 9,
        "density": 0.5,
        "variation": 0.4,
        "groove": 0.5,
        "groove_model": "rule-based",
    }
    assert metadata["template"] == {
        "id": ROMAN,
        "name": "Roman 9/8, two-dum form, 2+2+2+3",
        "version": 1,
        "verified_by_musician": False,
    }
    assert metadata["timing"]["quarter_notes_per_minute"] == 120
    assert metadata["timing"]["seconds"] == 18
    assert metadata["midi"]["sha256"] == sha256(midi).hexdigest()
    assert metadata["midi"]["notes"] == {"dum": 64, "tek": 63, "ka": 62}
    assert metadata["wav"]["sha256"] == sha256(wav).hexdigest()
    assert metadata["wav"]["frames"] == len(decode_wav(wav)) == 18 * 44100
    assert list(read_notes(midi)) == ["Darbuka"]


def test_generate_twice_gives_identical_files(tmp_path, kit_dir):
    for folder in ("a", "b"):
        assert main([*ONE, "--name", "beat", "--kit", str(kit_dir), "--out", str(tmp_path / folder)]) == 0
    for suffix in ("mid", "wav", "json"):
        assert (tmp_path / "a" / f"beat.{suffix}").read_bytes() == (
            tmp_path / "b" / f"beat.{suffix}"
        ).read_bytes()


@pytest.mark.parametrize(
    ("arguments", "expected"),
    [
        (["--usul", "waltz"], "unknown usul 'waltz'. Available: darbuka-4-4-maqsum, roman-9-8-2223"),
        (["--usul", "../templates/roman-9-8-2223"], "unknown usul"),
        (["--usul", "example-9-8-2223"], "cannot be played"),
        (["--tempo", "110"], "110 eighth notes per minute equals 55 quarter notes per minute"),
        (["--seed", "-1"], "seed must be"),
        (["--density", "nan"], "density must be"),
        (["--name", "../beat"], "name must be a file name"),
        (["--kit", "missing-kit"], "no kit.yaml"),
    ],
)
def test_errors_are_short_and_clear(tmp_path, kit_dir, capsys, arguments, expected):
    command = [*ONE, "--kit", str(kit_dir), "--out", str(tmp_path / "out"), *arguments]
    assert main(command) == 1
    error = capsys.readouterr().err
    assert error.startswith("error: ")
    assert expected in error
    assert not (tmp_path / "out").exists()


def test_tempo_unit_has_no_default(capsys):
    with pytest.raises(SystemExit):
        main(["generate", "--usul", ROMAN, "--tempo", "110", "--seed", "1"])
    assert "--tempo-unit" in capsys.readouterr().err


def test_listening_set(tmp_path, kit_dir, capsys):
    command = ["listening-set", "--kit", str(kit_dir), "--out", str(tmp_path)]
    assert main(command) == 0
    names = [f"{rhythm}{number}" for rhythm in "RT" for number in range(1, 6)]
    assert sorted(path.name for path in tmp_path.iterdir()) == sorted(
        ["scores.md", *(f"{name}.{suffix}" for name in names for suffix in ("json", "mid", "wav"))]
    )
    metadata = [json.loads((tmp_path / f"{name}.json").read_text(encoding="utf-8")) for name in names]
    for beats in (metadata[:5], metadata[5:]):
        assert len({beat["template"]["id"] for beat in beats}) == 1
        for value in ("seed", "density"):
            assert len({beat["parameters"][value] for beat in beats}) == 5
        assert len({beat["parameters"]["tempo"]["bpm"] for beat in beats}) == 5

    sheet = tmp_path / "scores.md"
    text = sheet.read_text(encoding="utf-8")
    assert all(f"| {name} |" in text for name in names)
    assert main(command) == 0, "an empty score sheet may be written again"

    scored = text.replace("| | | | |", "| 2 | 1 | 1 | good |", 1)
    sheet.write_text(scored, encoding="utf-8", newline="\n")
    assert main(command) == 1
    assert "has scores" in capsys.readouterr().err
    assert sheet.read_text(encoding="utf-8") == scored


def test_learned_drums(tmp_path, kit_dir, capsys):
    arguments = ["generate", "--usul", "darbuka-4-4-maqsum", "--tempo", "95", "--tempo-unit", "quarter"]
    arguments += ["--seed", "3", "--drums", "learned", "--drum-style", "funk", "--out", str(tmp_path)]
    assert main(arguments) == 0
    metadata = json.loads(next(tmp_path.glob("*-learned-funk.json")).read_text(encoding="utf-8"))
    assert metadata["drums"] == {"source": "learned", "style": "funk", "model": "gmd-gru-v1"}
    assert b"Drums" in next(tmp_path.glob("*.mid")).read_bytes()
