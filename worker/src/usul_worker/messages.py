"""Reads requests and builds events. The schemas in contracts/ are the single source of truth."""

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import cache
from typing import Any
from uuid import UUID, uuid5

from jsonschema import Draft202012Validator

from usul_worker.beat.model import ParameterError
from usul_worker.beat.request import JobRequest, request_of
from usul_worker.config import REPO_ROOT

SCHEMA_DIR = REPO_ROOT / "contracts" / "schemas"

REQUESTED = "beat.job.requested.v4"
RENDER_REQUESTED = "beat.render.requested.v3"
# Older versions can still be in the queue when a new version starts. v3 and render v2 have no drums,
# v2 and render v1 also no kit.
REQUESTS_BEFORE = ("beat.job.requested.v3", "beat.job.requested.v2")
RENDERS_BEFORE = ("beat.render.requested.v2", "beat.render.requested.v1")
PROGRESSED = "beat.job.progressed.v1"
COMPLETED = "beat.job.completed.v1"
FAILED = "beat.job.failed.v1"


class InvalidMessageError(ValueError):
    """The request breaks its contract. No retry can fix it."""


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
        known = type_ in (RENDER_REQUESTED, *REQUESTS_BEFORE, *RENDERS_BEFORE)
        validator = _validator(type_ if known else REQUESTED)
        problems = [f"{error.json_path}: {error.message}" for error in validator.iter_errors(message)]
    except (ValueError, OverflowError, RecursionError) as error:
        raise InvalidMessageError(f"not a JSON message: {error}") from error
    if problems:
        raise InvalidMessageError("; ".join(problems)[:1000])

    try:
        return request_of(message, is_edit=type_ in (RENDER_REQUESTED, *RENDERS_BEFORE))
    except ParameterError as error:
        raise InvalidMessageError(str(error)) from error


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


def _no_constant(name: str) -> None:
    raise ValueError(f"{name} is not JSON")


@cache
def _validator(message: str) -> Draft202012Validator:
    schema = json.loads((SCHEMA_DIR / f"{message}.schema.json").read_text(encoding="utf-8"))
    return Draft202012Validator(schema, format_checker=Draft202012Validator.FORMAT_CHECKER)
