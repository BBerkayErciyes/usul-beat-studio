"""Everything to send to a darbuka player: the blind pattern comparison and the click tracks."""

from dataclasses import dataclass, replace
from pathlib import Path

from usul_worker.beat.generate import plain_beat
from usul_worker.beat.model import Tempo, TempoUnit, Usul
from usul_worker.click import render_click_track
from usul_worker.comparison import blind_candidates
from usul_worker.config import REPO_ROOT
from usul_worker.kit import Kit
from usul_worker.listening_set import DARBUKA, ROMAN
from usul_worker.sampler import Sampler
from usul_worker.usul_template import load_usul
from usul_worker.wav import encode_wav

ANSWER_SHEET_SOURCE = REPO_ROOT / "docs" / "data" / "darbuka-answer-sheet.txt"

COMPARISON_SECONDS = 20
COMPARISON_TEMPOS = (80, 110)
DARBUKA_COMPARISON_TEMPO = 95

# Quarter notes per minute, from docs/data/darbuka-recording-guide.md. The names match its file names.
CLICK_TRACKS = (
    ("roman98", ROMAN, (80, 100, 120, 140)),
    ("maksum44", DARBUKA, (75, 95, 120, 150)),
)


class PlayerFilesError(RuntimeError):
    """Writing the files would replace answers, or change letters that were already sent."""


@dataclass(frozen=True, slots=True)
class PlayerFiles:
    comparison: Path
    clicks: Path
    answer_key: Path


def write_player_files(directory: Path, kit: Kit) -> PlayerFiles:
    files = PlayerFiles(
        directory / "1-karsilastirma", directory / "2-klik", directory / "answer-key-do-not-send.txt"
    )
    roman, darbuka = load_usul(ROMAN), load_usul(DARBUKA)
    labelled = blind_candidates(roman)

    # The mark at the start helps phones and old editors to show the Turkish letters.
    sheet = "\ufeff" + ANSWER_SHEET_SOURCE.read_text(encoding="utf-8")
    key = _answer_key({label: candidate.description for label, candidate in labelled.items()})
    texts = {files.comparison / "cevap-formu.txt": sheet, files.answer_key: key}
    for path, text in texts.items():
        if path.exists() and path.read_text(encoding="utf-8") != text:
            raise PlayerFilesError(f"{path} was changed. Choose another folder with --out")

    files.comparison.mkdir(parents=True, exist_ok=True)
    files.clicks.mkdir(parents=True, exist_ok=True)
    for path, text in texts.items():
        path.write_text(text, encoding="utf-8", newline="\n")

    sampler = Sampler(_one_take_per_stroke(kit))
    for label, candidate in labelled.items():
        for bpm in COMPARISON_TEMPOS:
            _write_plain(files.comparison / f"{label}_{bpm}.wav", candidate.usul, bpm, sampler)
    _write_plain(
        files.comparison / f"dort-dort_{DARBUKA_COMPARISON_TEMPO}.wav",
        darbuka,
        DARBUKA_COMPARISON_TEMPO,
        sampler,
    )
    for name, usul_id, tempos in CLICK_TRACKS:
        for bpm in tempos:
            track = render_click_track(load_usul(usul_id), Tempo(bpm, TempoUnit.QUARTER))
            (files.clicks / f"klik_{name}_{bpm}.wav").write_bytes(encode_wav(track))
    return files


def _write_plain(path: Path, usul: Usul, bpm: int, sampler: Sampler) -> None:
    tempo = Tempo(bpm, TempoUnit.QUARTER)
    bars = round(COMPARISON_SECONDS * tempo.quarter_bpm / 60 / (usul.meter[0] * 4 / usul.meter[1]))
    path.write_bytes(encode_wav(sampler.render(plain_beat(usul, tempo, bars))))


def _one_take_per_stroke(kit: Kit) -> Kit:
    """Takes rotate per stroke. One more dum would change the sound of the dums after it.

    With one take, two candidates differ only where their strokes differ.
    """
    return replace(
        kit,
        sounds={
            stroke: replace(
                sound, layers=tuple(replace(layer, takes=layer.takes[:1]) for layer in sound.layers)
            )
            for stroke, sound in kit.sounds.items()
        },
    )


def _answer_key(descriptions: dict[str, str]) -> str:
    lines = [
        "ANSWER KEY. Do not send this file. Do not open it before the comparison is done.",
        "",
        "Counts are eighth notes of the 9/8 bar. All candidates have dum on 1 and tek on 7 and 8.",
        "",
        *(f"{label}: {description}" for label, description in descriptions.items()),
        "",
        "dum on 3, tek on 5: the current template, from Darbukastan and Baba Yaga Music",
        "tek on 3, dum on 5: Aydin 2016, usul Evfer. Aydin also writes a tek on 4, which is left out here",
        "dum on 3, dum on 5: Ritmik. It also writes teks on 2 and 4, which are left out here",
        "",
        "Sources: docs/design/phase-1-generator.md",
    ]
    return "\n".join(lines) + "\n"
