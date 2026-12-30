"""Reads requests and builds events. The schemas in contracts/ are the single source of truth."""

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import cache
from typing import Any
from uuid import UUID, uuid5

from jsonschema import Draft202012Validator

from usul_worker.beat.choice import AUTO
from usul_worker.config import REPO_ROOT
from usul_worker.song_job import KEYS, RequestError, SongRequest, edited_from

SCHEMA_DIR = REPO_ROOT / "contracts" / "schemas"

REQUESTED = "beat.job.requested.v8"
STEMS_REQUESTED = "beat.stems.requested.v3"
# The same two for a song with edited notes.
RENDER_REQUESTED = "beat.render.requested.v4"
EDITED_STEMS_REQUESTED = "beat.stems.requested.v4"
REQUESTS = (REQUESTED, STEMS_REQUESTED, RENDER_REQUESTED, EDITED_STEMS_REQUESTED)
PROGRESSED = "beat.job.progressed.v1"
PREVIEWED = "beat.job.previewed.v1"
COMPLETED = "beat.job.completed.v3"
STEMS_FINISHED = "beat.stems.finished.v1"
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
class StoredSong:
    bpm: int
    key: str
    midi: StoredFile
    wav: StoredFile
    loop: StoredFile | None  # None: the job was a loop, wav is it.


@dataclass(frozen=True, slots=True)
class Event:
    """An outgoing message. The same event of the same job always has the same id."""

    type: str
    job_id: str
    message_id: str
    body: bytes


@dataclass(frozen=True, slots=True)
class StemsRequest:
    """The stems of a song that exists already, by its recipe."""

    song: SongRequest
    message_id: str


def read_request(body: bytes) -> SongRequest | StemsRequest:
    try:
        message = json.loads(body, parse_constant=_no_constant)
        type_ = message.get("type") if isinstance(message, dict) else None
        validator = _validator(type_ if type_ in REQUESTS else REQUESTED)
        problems = [f"{error.json_path}: {error.message}" for error in validator.iter_errors(message)]
    except (ValueError, OverflowError, RecursionError) as error:
        raise InvalidMessageError(f"not a JSON message: {error}") from error
    if problems:
        raise InvalidMessageError("; ".join(problems)[:1000])

    payload = message["payload"]
    try:
        edited = edited_from(payload)
    except RequestError as error:
        raise InvalidMessageError(str(error)) from error
    request = SongRequest(
        job_id=str(UUID(message["jobId"])),
        style_id=payload["styleId"],
        bpm=None if payload["bpm"] is None else int(payload["bpm"]),
        tonic=None if payload["key"] is None else KEYS.index(payload["key"]),
        length=payload["length"],
        seed=int(payload["seed"]),
        model_version=payload["modelVersion"],
        layers={layer: sound for layer, sound in payload["layers"].items() if sound != AUTO},
        edited=edited,
    )
    wants_stems = type_ in (STEMS_REQUESTED, EDITED_STEMS_REQUESTED)
    return StemsRequest(request, str(UUID(message["messageId"]))) if wants_stems else request


def progressed(job_id: str, state: str, attempt: int) -> Event:
    return _event(PROGRESSED, job_id, f"progressed:{attempt}:{state}", {"state": state, "attempt": attempt})


def previewed(job_id: str, bpm: int, key: str, loop: StoredFile) -> Event:
    return _event(PREVIEWED, job_id, "previewed", {"bpm": bpm, "key": key, "loop": _artifact(loop)})


def stems_finished(request: StemsRequest, stems: StoredFile | None, code: str | None = None) -> Event:
    """Stems can be asked for again after a failure, so the id depends on the request."""
    payload = {"stems": None if stems is None else _artifact(stems), "errorCode": code}
    return _event(STEMS_FINISHED, request.song.job_id, f"stems:{request.message_id}", payload)


def completed(request: SongRequest, stored: StoredSong) -> Event:
    payload = {
        "seed": request.seed,
        "modelVersion": request.model_version,
        "bpm": stored.bpm,
        "key": stored.key,
        "artifacts": {
            "midi": _artifact(stored.midi),
            "wav": _artifact(stored.wav),
            "loop": None if stored.loop is None else _artifact(stored.loop),
        },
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
