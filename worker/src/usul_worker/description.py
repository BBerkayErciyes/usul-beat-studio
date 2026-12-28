"""The content of beat.json. Needs neither the sounds nor the audio, so it also runs in the browser."""

import hashlib
import json
from dataclasses import asdict, dataclass
from typing import Any

from usul_worker.beat.model import (
    PPQ,
    Beat,
    MixPreset,
    NoteEvent,
    Pattern,
    Shelf,
    Stroke,
    StrokePreset,
    Tail,
)
from usul_worker.beat.timing import SAMPLE_RATE, sample_position
from usul_worker.beat.trap import has_trap_layer
from usul_worker.midi import GM_NOTES, PERCUSSION_CHANNEL, track_name

FORMAT_VERSION = 4


@dataclass(frozen=True, slots=True)
class KitName:
    name: str
    version: int
    sha256: str


def beat_file(beat: Beat, kit: KitName, midi: bytes, wav_sha256: str) -> str:
    return json.dumps(describe(beat, kit, midi, wav_sha256), indent=2, ensure_ascii=False) + "\n"


def describe(beat: Beat, kit: KitName, midi: bytes, wav_sha256: str) -> dict[str, Any]:
    """Everything about the beat, see contracts/schemas/beat.file.v4.schema.json.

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
            "name": kit.name,
            "version": kit.version,
            "sha256": kit.sha256,
        },
        "preset": describe_preset(beat.preset) if beat.preset else None,
        "drums": _describe_drums(beat),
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
            "tracks": [track_name(beat, track) for track in beat.audible.tracks],
            "notes": {stroke.value: note for stroke, note in GM_NOTES.items() if stroke in used},
        },
        "wav": {
            "sha256": wav_sha256,
            "sample_rate": SAMPLE_RATE,
            "bits": 24,
            "channels": 2,
            "frames": sample_position(pattern, pattern.total_ticks),
        },
    }


def _describe_drums(beat: Beat) -> dict[str, str] | None:
    """Where the drum kit comes from. None for a rhythm without one."""
    if not has_trap_layer(beat.pattern.usul):
        return None
    if beat.drums is None:
        return {"source": "trap"}
    return {"source": "learned", "style": beat.drums.style, "model": beat.drums.model}


def describe_preset(preset: MixPreset) -> dict[str, Any]:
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


def read_preset(values: dict[str, Any]) -> MixPreset:
    """The opposite of describe_preset."""
    return MixPreset(
        values["id"],
        values["darbuka_semitones"],
        tuple(
            (
                Stroke(each["stroke"]),
                StrokePreset(
                    each["gain_db"],
                    Shelf(**each["shelf"]) if each["shelf"] else None,
                    Tail(**each["tail"]) if each["tail"] else None,
                ),
            )
            for each in values["strokes"]
        ),
    )
