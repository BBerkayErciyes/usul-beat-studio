"""Builds request messages for tests."""

import json
from uuid import uuid4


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
    }
    return {
        "messageId": str(uuid4()),
        "type": "beat.job.requested.v2",
        "occurredAt": "2026-01-15T10:00:00Z",
        "jobId": str(uuid4()),
        "payload": payload | changes,
    }


def request_body(**changes) -> bytes:
    return json.dumps(request_message(**changes)).encode()
