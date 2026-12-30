"""Builds request messages for tests."""

import json
from uuid import uuid4

from usul_worker.beat.choice import CHOICES
from usul_worker.beat.request import JobRequest, request_of


def request_message(**changes) -> dict:
    payload = {
        "usulId": "roman-9-8-2223",
        "bpm": 110,
        "bars": 8,
        "density": 0.5,
        "variation": 0.4,
        "groove": 0.5,
        "seed": 1,
        "modelVersion": "rule-v1",
        "kit": "synth-basic",
        "mixPreset": None,
        "drums": None,
    }
    return {
        "messageId": str(uuid4()),
        "type": "beat.job.requested.v4",
        "occurredAt": "2026-01-15T10:00:00Z",
        "jobId": str(uuid4()),
        "payload": payload | changes,
    }


def request_body(**changes) -> bytes:
    return json.dumps(request_message(**changes)).encode()


def render_message(beat, mix=None, **changes) -> dict:
    """The request to render exactly this beat, as the backend sends it."""
    parameters = beat.parameters
    message = request_message(
        usulId=parameters.usul_id,
        bpm=float(parameters.tempo.quarter_bpm),
        density=parameters.density,
        variation=parameters.variation,
        groove=parameters.groove,
        seed=parameters.seed,
        parentJobId=str(uuid4()),
        events=[
            {
                "gridTick": event.grid_tick,
                "offset": event.offset,
                "stroke": event.stroke.value,
                "role": event.role.value,
                "velocity": event.velocity,
            }
            for event in beat.pattern.events
        ],
        mix=mix or {"darbukaSemitones": 0, "strokes": []},
    )
    message["type"] = "beat.render.requested.v3"
    message["payload"] |= changes
    return message


def render_body(beat, mix=None, **changes) -> bytes:
    return json.dumps(render_message(beat, mix, **changes)).encode()


def before_drums(message: dict) -> bytes:
    """The same request in the version without a choice of drums."""
    old = {
        "beat.job.requested.v4": "beat.job.requested.v3",
        "beat.render.requested.v3": "beat.render.requested.v2",
    }
    return _earlier(message, old, ("drums",))


def before_kits(message: dict) -> bytes:
    """The same request in the version without a kit."""
    old = {
        "beat.job.requested.v4": "beat.job.requested.v2",
        "beat.render.requested.v3": "beat.render.requested.v1",
    }
    return _earlier(message, old, ("kit", "mixPreset", "drums"))


def _earlier(message: dict, types: dict, without: tuple) -> bytes:
    payload = {key: value for key, value in message["payload"].items() if key not in without}
    return json.dumps(message | {"type": types[message["type"]], "payload": payload}).encode()


def read_old(body: bytes) -> JobRequest:
    """The requests of the usul studio, which only the library still reads."""
    message = json.loads(body)
    return request_of(message, is_edit="events" in message["payload"])


def song_message(**changes) -> dict:
    """A request of the rap studio: the shortest one."""
    payload = {
        "styleId": "hard-weight-draft",
        "bpm": None,
        "key": None,
        "length": "loop",
        "seed": 4,
        "modelVersion": "song-v3",
        "layers": dict.fromkeys(CHOICES, "auto"),
    }
    return {
        "messageId": str(uuid4()),
        "type": "beat.job.requested.v7",
        "occurredAt": "2026-01-15T10:00:00Z",
        "jobId": str(uuid4()),
        "payload": payload | changes,
    }


def stems_message(**changes) -> dict:
    message = song_message(**({"bpm": 170, "key": "F#"} | changes))
    return message | {"type": "beat.stems.requested.v2"}


def song_body(**changes) -> bytes:
    return json.dumps(song_message(**changes)).encode()
