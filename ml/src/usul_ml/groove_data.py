"""The Groove MIDI Dataset as bars of 16 steps, see docs/design/phase-2-learned-drums.md."""

import csv
import hashlib
import io
import zipfile
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import mido
from usul_worker.beat.learned import MAX_OFFSET, SILENCE, STEP_TICKS, STEPS, STYLES, VOICES, Step
from usul_worker.beat.model import PPQ, Stroke

from usul_ml.config import DATA_DIR

ARCHIVE = DATA_DIR / "raw" / "groove" / "groove-v1.0.0-midionly.zip"
CHECKSUM = "651cbc524ffb891be1a3e46d89dc82a1cecb09a57c748c7b45b844c4841dcc1e"
SPLITS = ("train", "validation", "test")

# Roland TD-11 notes. Everything that is not listed is left out.
VOICE_OF = {
    36: Stroke.KICK,
    **dict.fromkeys((38, 40, 37), Stroke.SNARE),
    **dict.fromkeys((42, 22, 51, 53, 59), Stroke.CLOSED_HAT),
    **dict.fromkeys((46, 26), Stroke.OPEN_HAT),
}
LEFT_OUT = {
    **dict.fromkeys((43, 58, 45, 47, 48, 50), "toms"),
    **dict.fromkeys((49, 52, 55, 57), "crash cymbals"),
    44: "pedal hi-hat",
}


@dataclass(frozen=True)
class Performance:
    id: str
    split: str
    style: str  # As in the dataset, before the division into STYLES.
    bpm: int
    steps: tuple[Step, ...]  # Whole bars.

    @property
    def style_index(self) -> int:
        primary = self.style.split("/")[0]
        return STYLES.index(primary if primary in STYLES else "other")

    @property
    def bars(self) -> list[tuple[Step, ...]]:
        return [self.steps[at : at + STEPS] for at in range(0, len(self.steps), STEPS)]


def quantize(notes: list[tuple[int, int, int]], lost: Counter) -> tuple[Step, ...]:
    """Notes as (tick at 480 per quarter, General MIDI note, velocity) to steps of whole bars."""
    places: dict[tuple[int, int], tuple[int, int]] = {}
    for tick, note, velocity in notes:
        lost["hits"] += 1
        stroke = VOICE_OF.get(note)
        if stroke is None:
            lost[LEFT_OUT.get(note, "unknown notes")] += 1
            continue
        step = (tick + STEP_TICKS // 2) // STEP_TICKS
        offset = max(-MAX_OFFSET, min(MAX_OFFSET, tick - step * STEP_TICKS))
        key = (step, VOICES.index(stroke))
        if key in places:
            lost["second hit of a voice on a step"] += 1
        if key not in places or velocity > places[key][0]:
            places[key] = (velocity, offset)
    if not places:
        return ()

    last = max(step for step, _ in places)
    # A final stroke on the next downbeat does not make another bar.
    if last % STEPS == 0 and last:
        for key in [key for key in places if key[0] == last]:
            del places[key]
            lost["after the last bar"] += 1
        last = max(step for step, _ in places)
    steps = [list(SILENCE) for _ in range((last // STEPS + 1) * STEPS)]
    for (step, voice), hit in places.items():
        steps[step][voice] = hit
    return tuple(tuple(step) for step in steps)


def read_notes(data: bytes) -> list[tuple[int, int, int]]:
    midi = mido.MidiFile(file=io.BytesIO(data))
    notes, tick = [], 0
    for message in mido.merge_tracks(midi.tracks):
        tick += message.time
        if message.type == "note_on" and message.velocity > 0:
            notes.append((round(tick * PPQ / midi.ticks_per_beat), message.note, message.velocity))
    return notes


def load(archive: Path = ARCHIVE) -> tuple[list[Performance], Counter]:
    """The 4/4 beats of all splits, and what the reduction to the kit has lost."""
    if not archive.is_file():
        raise SystemExit(f"{archive} is missing. Download it from the address in data/manifest.yaml")
    content = archive.read_bytes()
    if hashlib.sha256(content).hexdigest() != CHECKSUM:
        raise SystemExit(f"{archive} does not have the checksum of the manifest")

    performances, lost = [], Counter()
    with zipfile.ZipFile(io.BytesIO(content)) as files:
        info = io.StringIO(files.read("groove/info.csv").decode("utf-8"))
        for row in csv.DictReader(info):
            if row["time_signature"] != "4-4" or row["beat_type"] != "beat":
                continue
            steps = quantize(read_notes(files.read(f"groove/{row['midi_filename']}")), lost)
            if steps:
                performances.append(
                    Performance(row["id"], row["split"], row["style"], int(row["bpm"]), steps)
                )
    return performances, lost
