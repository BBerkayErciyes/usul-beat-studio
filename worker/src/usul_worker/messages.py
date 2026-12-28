"""Reads requests and builds events. The schemas in contracts/ are the single source of truth."""

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import cache
from typing import Any
from uuid import UUID, uuid5

from jsonschema import Draft202012Validator

from usul_worker.beat.edit import track_of
from usul_worker.beat.model import (
    BeatParameters,
    Mix,
    NoteEvent,
    ParameterError,
    Role,
    Stroke,
    StrokeMix,
    Tempo,
    TempoUnit,
)
from usul_worker.config import REPO_ROOT

SCHEMA_DIR = REPO_ROOT / "contracts" / "schemas"

REQUESTED = "beat.job.requested.v3"
RENDER_REQUESTED = "beat.render.requested.v2"
# Without a kit. They can still be in the queue when a new version starts.
REQUESTED_BEFORE = "beat.job.requested.v2"
RENDER_REQUESTED_BEFORE = "beat.render.requested.v1"
KIT_BEFORE = "synth-basic"
PROGRESSED = "beat.job.progressed.v1"
COMPLETED = "beat.job.completed.v1"
FAILED = "beat.job.failed.v1"


class InvalidMessageError(ValueError):
    """The request breaks its contract. No retry can fix it."""


@dataclass(frozen=True, slots=True)
class Edit:
    """An edited beat: render these events, generate nothing."""

    parent_job_id: str
    events: tuple[NoteEvent, ...]
    mix: Mix


@dataclass(frozen=True, slots=True)
class JobRequest:
    job_id: str
    usul_id: str
    tempo: Tempo
    seed: int
    density: float
    variation: float
    groove: float
    model_version: str
    kit: str
    mix_preset: str | None
    edit: Edit | None = None

    def parameters(self) -> BeatParameters:
        return BeatParameters(self.usul_id, self.tempo, self.seed, self.density, self.variation, self.groove)


@dataclass(frozen=True, slots=True)
class StoredFile:
    key: str
    content_type: str
    size: int
    sha256: str


@dataclass(frozen=True, slots=True)
class StoredBeat:
    midi: StoredFile
    wav: StoredFile


@dataclass(frozen=True, slots=True)
class Event:
    """An outgoing message. The same event of the same job always has the same id."""

    type: str
    job_id: str
    message_id: str
    body: bytes


def read_request(body: bytes) -> JobRequest:
    try:
        message = json.loads(body, parse_constant=_no_constant)
        type_ = message.get("type") if isinstance(message, dict) else None
        known = type_ in (RENDER_REQUESTED, REQUESTED_BEFORE, RENDER_REQUESTED_BEFORE)
        validator = _validator(type_ if known else REQUESTED)
        problems = [f"{error.json_path}: {error.message}" for error in validator.iter_errors(message)]
    except (ValueError, OverflowError, RecursionError) as error:
        raise InvalidMessageError(f"not a JSON message: {error}") from error
    if problems:
        raise InvalidMessageError("; ".join(problems)[:1000])

    payload = message["payload"]
    try:
        edit = _edit(payload) if type_ in (RENDER_REQUESTED, RENDER_REQUESTED_BEFORE) else None
    except ParameterError as error:
        raise InvalidMessageError(str(error)) from error
    request = JobRequest(
        job_id=str(UUID(message["jobId"])),
        usul_id=payload["usulId"],
        tempo=_tempo(payload["bpm"]),
        seed=int(payload["seed"]),
        density=payload["density"],
        variation=payload["variation"],
        groove=payload["groove"],
        model_version=payload["modelVersion"],
        kit=payload.get("kit", KIT_BEFORE),
        mix_preset=payload.get("mixPreset"),
        edit=edit,
    )
    try:
        request.parameters()
    except ParameterError as error:
        raise InvalidMessageError(str(error)) from error
    return request


def _edit(payload: dict[str, Any]) -> Edit:
    events = tuple(
        NoteEvent(
            grid_tick=int(event["gridTick"]),
            track=track_of(Stroke(event["stroke"])),
            stroke=Stroke(event["stroke"]),
            role=Role(event["role"]),
            velocity=int(event["velocity"]),
            offset=int(event["offset"]),
        )
        for event in payload["events"]
    )
    mix = Mix(
        float(payload["mix"]["darbukaSemitones"]),
        tuple(
            (
                Stroke(control["stroke"]),
                StrokeMix(float(control["gainDb"]), float(control["semitones"]), control["muted"]),
            )
            for control in payload["mix"]["strokes"]
        ),
    )
    return Edit(str(UUID(payload["parentJobId"])), events, mix)


def progressed(job_id: str, state: str, attempt: int) -> Event:
    return _event(PROGRESSED, job_id, f"progressed:{attempt}:{state}", {"state": state, "attempt": attempt})


def completed(request: JobRequest, stored: StoredBeat) -> Event:
    payload = {
        "seed": request.seed,
        "modelVersion": request.model_version,
        "artifacts": {"midi": _artifact(stored.midi), "wav": _artifact(stored.wav)},
    }
    return _event(COMPLETED, request.job_id, "completed", payload)


def failed(job_id: str, code: str, text: str, attempts: int) -> Event:
    payload = {"errorCode": code, "message": text[:500], "attempts": attempts}
    return _event(FAILED, job_id, "failed", payload)


def _event(type_: str, job_id: str, meaning: str, payload: dict[str, Any]) -> Event:
    message_id = str(uuid5(UUID(job_id), meaning))
    message = {
        "messageId": message_id,
        "type": type_,
        "occurredAt": datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "jobId": job_id,
        "payload": payload,
    }
    return Event(type_, job_id, message_id, json.dumps(message).encode("utf-8"))


def _artifact(file: StoredFile) -> dict[str, Any]:
    return {
        "key": file.key,
        "contentType": file.content_type,
        "sizeBytes": file.size,
        "sha256": file.sha256,
    }


def _tempo(quarter_bpm: float) -> Tempo:
    """The message counts quarter notes. A half value is a whole number of eighth notes."""
    if quarter_bpm == int(quarter_bpm):
        return Tempo(int(quarter_bpm), TempoUnit.QUARTER)
    return Tempo(int(quarter_bpm * 2), TempoUnit.EIGHTH)


def _no_constant(name: str) -> None:
    raise ValueError(f"{name} is not JSON")


@cache
def _validator(message: str) -> Draft202012Validator:
    schema = json.loads((SCHEMA_DIR / f"{message}.schema.json").read_text(encoding="utf-8"))
    return Draft202012Validator(schema, format_checker=Draft202012Validator.FORMAT_CHECKER)
