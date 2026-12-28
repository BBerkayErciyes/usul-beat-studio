"""Turns a beat into the content of its MIDI, WAV and metadata files, and writes them."""

import hashlib
import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from usul_worker.beat.model import PPQ, Beat, MixPreset, NoteEvent, Pattern
from usul_worker.midi import GM_NOTES, PERCUSSION_CHANNEL, TRACK_NAMES, write_midi
from usul_worker.sampler import Sampler, sample_position
from usul_worker.wav import SAMPLE_RATE, encode_wav

FORMAT_VERSION = 3


@dataclass(frozen=True, slots=True)
class BeatFiles:
    midi: Path
    wav: Path
    metadata: Path


@dataclass(frozen=True, slots=True)
class EncodedBeat:
    midi: bytes
    wav: bytes
    metadata: bytes


def encode_beat(beat: Beat, sampler: Sampler) -> EncodedBeat:
    """The command line and the worker both use this, so equal input gives equal files."""
    midi = write_midi(beat)
    wav = encode_wav(sampler.render(beat))
    text = json.dumps(describe(beat, sampler, midi, wav), indent=2, ensure_ascii=False) + "\n"
    return EncodedBeat(midi, wav, text.encode("utf-8"))


def export_beat(beat: Beat, sampler: Sampler, directory: Path, name: str) -> BeatFiles:
    encoded = encode_beat(beat, sampler)
    directory.mkdir(parents=True, exist_ok=True)
    files = BeatFiles(directory / f"{name}.mid", directory / f"{name}.wav", directory / f"{name}.json")
    files.midi.write_bytes(encoded.midi)
    files.wav.write_bytes(encoded.wav)
    files.metadata.write_bytes(encoded.metadata)
    return files


def describe(beat: Beat, sampler: Sampler, midi: bytes, wav: bytes) -> dict[str, Any]:
    """Everything about the beat, see contracts/schemas/beat.file.v3.schema.json.

    There is no timestamp, so equal input gives equal text.
    """
    parameters, pattern, usul = beat.parameters, beat.pattern, beat.pattern.usul
    used = {event.stroke for event in beat.audible.events}
    return {
        "format_version": FORMAT_VERSION,
        "generator_version": beat.generator_version,
        "edit": {"parent_job_id": beat.parent_job_id} if beat.parent_job_id else None,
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
        "preset": _describe_preset(beat.preset) if beat.preset else None,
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
        "events": [_describe_event(pattern, event) for event in pattern.events],
        "mix": {
            "darbuka_semitones": beat.mix.darbuka_semitones,
            "strokes": [
                {
                    "stroke": stroke.value,
                    "gain_db": control.gain_db,
                    "semitones": control.semitones,
                    "muted": control.muted,
                }
                for stroke, control in beat.mix.strokes
            ],
        },
        "midi": {
            "sha256": hashlib.sha256(midi).hexdigest(),
            "channel": PERCUSSION_CHANNEL + 1,
            "tracks": [TRACK_NAMES[track] for track in beat.audible.tracks],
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


def _describe_preset(preset: MixPreset) -> dict[str, Any]:
    return {
        "id": preset.id,
        "darbuka_semitones": preset.darbuka_semitones,
        "strokes": [
            {
                "stroke": stroke.value,
                "gain_db": values.gain_db,
                "shelf": asdict(values.shelf) if values.shelf else None,
                "tail": asdict(values.tail) if values.tail else None,
            }
            for stroke, values in preset.strokes
        ],
    }


def _describe_event(pattern: Pattern, event: NoteEvent) -> dict[str, Any]:
    return {
        "tick": pattern.position(event),
        "grid_tick": event.grid_tick,
        "offset": event.offset,
        "stroke": event.stroke.value,
        "track": event.track.value,
        "role": event.role.value,
        "velocity": event.velocity,
    }
