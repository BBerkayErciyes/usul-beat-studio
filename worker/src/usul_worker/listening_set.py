"""Ten beats for a manual listening test, with an empty score sheet."""

from pathlib import Path

from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.model import GENERATOR_VERSION, BeatParameters, Tempo, TempoUnit
from usul_worker.export import BeatFiles, export_beat
from usul_worker.sampler import Sampler
from usul_worker.usul_template import load_usul

GROOVE_MODEL = "rule-based"
SCORE_SHEET = "scores.md"

ROMAN, DARBUKA = "roman-9-8-2223", "darbuka-4-4-maqsum"

# Name, usul, quarter notes per minute, seed, density, variation, groove.
# The tempos are those of docs/validation/suno-listening-test.md, so the results can be compared.
BEATS = (
    ("R1", ROMAN, 80, 101, 0.7, 0.3, 0.5),
    ("R2", ROMAN, 95, 102, 0.3, 0.5, 0.4),
    ("R3", ROMAN, 110, 103, 0.5, 0.4, 0.6),
    ("R4", ROMAN, 125, 104, 0.9, 0.6, 0.5),
    ("R5", ROMAN, 140, 105, 0.4, 0.2, 0.3),
    ("T1", DARBUKA, 75, 201, 0.8, 0.4, 0.6),
    ("T2", DARBUKA, 90, 202, 0.5, 0.3, 0.5),
    ("T3", DARBUKA, 120, 203, 0.6, 0.6, 0.4),
    ("T4", DARBUKA, 140, 204, 0.3, 0.4, 0.5),
    ("T5", DARBUKA, 155, 205, 0.4, 0.2, 0.3),
)


class ListeningSetError(RuntimeError):
    """The set cannot be written without losing scores."""


def write_listening_set(directory: Path, sampler: Sampler) -> list[BeatFiles]:
    sheet = directory / SCORE_SHEET
    text = _score_sheet(sampler)
    if sheet.exists() and sheet.read_text(encoding="utf-8") != text:
        raise ListeningSetError(
            f"{sheet} has scores or belongs to another version. Choose another folder with --out"
        )

    files = []
    for name, usul_id, bpm, seed, density, variation, groove in BEATS:
        parameters = BeatParameters(
            usul_id, Tempo(bpm, TempoUnit.QUARTER), seed, density=density, variation=variation, groove=groove
        )
        beat = generate_beat(load_usul(usul_id), parameters, GROOVE_MODELS[GROOVE_MODEL])
        files.append(export_beat(beat, sampler, directory, name))
    sheet.write_text(text, encoding="utf-8", newline="\n")
    return files


def _score_sheet(sampler: Sampler) -> str:
    lines = [
        "# Listening set",
        "",
        f"Generator {GENERATOR_VERSION}, kit {sampler.kit.name} {sampler.kit.version}, "
        f"groove model {GROOVE_MODEL}. The patterns are not verified by a musician.",
        "",
        "Play every WAV file in a loop. Tempo is in quarter notes per minute. For 9/8, count",
        "`1-2 1-2 1-2 1-2-3` in even eighth notes.",
        "",
        "Scores: 0 = no, 1 = partly, 2 = yes.",
        "",
        "| Beat | Usul | Tempo | Seed | Density | Variation | Groove "
        "| Meter clear (0-2) | Natural (0-2) | Would use (0-2) | Notes |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    lines += [
        f"| {name} | {usul_id} | {bpm} | {seed} | {density} | {variation} | {groove} | | | | |"
        for name, usul_id, bpm, seed, density, variation, groove in BEATS
    ]
    return "\n".join(lines) + "\n"
