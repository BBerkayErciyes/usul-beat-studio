"""Writes the MIDI, WAV and metadata files of a beat."""

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from usul_worker.beat.model import PPQ, Beat
from usul_worker.midi import GM_NOTES, PERCUSSION_CHANNEL, TRACK_NAMES, write_midi
from usul_worker.sampler import Sampler, sample_position
from usul_worker.wav import SAMPLE_RATE, encode_wav


@dataclass(frozen=True, slots=True)
class BeatFiles:
    midi: Path
    wav: Path
    metadata: Path


def export_beat(beat: Beat, sampler: Sampler, directory: Path, name: str) -> BeatFiles:
    midi = write_midi(beat)
    wav = encode_wav(sampler.render(beat))
    metadata = describe(beat, sampler, midi, wav)

    directory.mkdir(parents=True, exist_ok=True)
    files = BeatFiles(directory / f"{name}.mid", directory / f"{name}.wav", directory / f"{name}.json")
    files.midi.write_bytes(midi)
    files.wav.write_bytes(wav)
    text = json.dumps(metadata, indent=2, ensure_ascii=False) + "\n"
    files.metadata.write_text(text, encoding="utf-8", newline="\n")
    return files


def describe(beat: Beat, sampler: Sampler, midi: bytes, wav: bytes) -> dict[str, Any]:
    """Everything needed to make the beat again. There is no timestamp, so equal input gives equal text."""
    parameters, pattern, usul = beat.parameters, beat.pattern, beat.pattern.usul
    used = {event.stroke for event in pattern.events}
    return {
        "generator_version": beat.generator_version,
        "parameters": {
            "usul": usul.id,
            "tempo": {"bpm": parameters.tempo.bpm, "unit": parameters.tempo.unit.value},
            "seed": parameters.seed,
            "density": parameters.density,
            "variation": parameters.variation,
            "groove": parameters.groove,
            "groove_model": beat.groove_model,
        },
        "template": {
            "id": usul.id,
            "name": usul.name,
            "version": usul.version,
            "verified_by_musician": usul.verified_by_musician,
        },
        "kit": {
            "name": sampler.kit.name,
            "version": sampler.kit.version,
            "sha256": sampler.kit.sha256,
        },
        "timing": {
            "bars": pattern.bars,
            "meter": f"{usul.meter[0]}/{usul.meter[1]}",
            "grouping": list(usul.grouping),
            "ppq": PPQ,
            "ticks": pattern.total_ticks,
            "quarter_notes_per_minute": float(pattern.tempo.quarter_bpm),
            "microseconds_per_quarter_note": pattern.tempo.microseconds_per_quarter,
            "seconds": round(float(pattern.seconds), 6),
        },
        "midi": {
            "sha256": hashlib.sha256(midi).hexdigest(),
            "channel": PERCUSSION_CHANNEL + 1,
            "tracks": [TRACK_NAMES[track] for track in pattern.tracks],
            "notes": {stroke.value: note for stroke, note in GM_NOTES.items() if stroke in used},
        },
        "wav": {
            "sha256": hashlib.sha256(wav).hexdigest(),
            "sample_rate": SAMPLE_RATE,
            "bits": 24,
            "channels": 2,
            "frames": sample_position(pattern, pattern.total_ticks),
        },
    }
