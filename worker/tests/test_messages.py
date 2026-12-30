import json

import pytest
from job_requests import song_body, song_message
from test_contracts import CONTRACTS, load, validator

from usul_worker.messages import (
    InvalidMessageError,
    StoredFile,
    StoredSong,
    completed,
    failed,
    previewed,
    progressed,
    read_request,
)

JOB = "3f0c2b7e-6d0f-4c7a-9b53-0f6f0f1c2a11"


def examples(kind):
    return sorted((CONTRACTS / "examples" / "beat.job.requested.v7" / kind).glob("*.json"))


@pytest.mark.parametrize("path", examples("valid"), ids=lambda path: path.stem)
def test_valid_examples_are_read(path):
    request = read_request(path.read_bytes())
    payload = load(path)["payload"]
    assert (request.style_id, request.bpm) == (payload["styleId"], payload["bpm"])
    assert (request.length, request.seed) == (payload["length"], payload["seed"])
    assert (request.tonic is None) == (payload["key"] is None)


@pytest.mark.parametrize("path", examples("invalid"), ids=lambda path: path.stem)
def test_invalid_examples_are_refused(path):
    with pytest.raises(InvalidMessageError):
        read_request(path.read_bytes())


@pytest.mark.parametrize(
    "body",
    [
        b"",
        b"[]",
        b"\xff\xfe\x00",
        b"[" * 100_000,
        song_body(bpm=float("nan")),
        song_body(bpm=144).replace(b"144", b"1e999"),
        # A request of the usul studio.
        json.dumps(song_message() | {"type": "beat.job.requested.v4"}).encode(),
        # The one before there were choices.
        json.dumps(song_message() | {"type": "beat.job.requested.v5"}).encode(),
    ],
)
def test_broken_bodies_are_refused(body):
    with pytest.raises(InvalidMessageError):
        read_request(body)


def test_key_is_read_as_a_pitch_class():
    assert read_request(song_body(key="C")).tonic == 0
    assert read_request(song_body(key="B")).tonic == 11


@pytest.mark.parametrize("has_loop", [True, False])
def test_events_fit_their_contracts(has_loop):
    request = read_request(song_body())

    def file(name, content_type):
        return StoredFile(f"jobs/{request.job_id}/{name}", content_type, 1, "ab" * 32)

    stored = StoredSong(
        170,
        "F#",
        file("beat.mid", "audio/midi"),
        file("beat.wav", "audio/wav"),
        file("loop.wav", "audio/wav") if has_loop else None,
    )
    for event in (
        progressed(request.job_id, "GENERATING", 1),
        previewed(request.job_id, 170, "F#", file("loop.wav", "audio/wav")),
        completed(request, stored),
        failed(request.job_id, "STORAGE_FAILED", "x" * 900, 5),
    ):
        assert list(validator(event.type).iter_errors(json.loads(event.body))) == []


def test_event_ids_follow_from_the_meaning():
    first = progressed(JOB, "RENDERING", 1)
    assert first.message_id == progressed(JOB, "RENDERING", 1).message_id
    others = [
        progressed(JOB, "RENDERING", 2),
        progressed(JOB, "GENERATING", 1),
        progressed(JOB[:-1] + "2", "RENDERING", 1),
        failed(JOB, "INTERNAL_ERROR", "x", 1),
    ]
    assert len({first.message_id, *(event.message_id for event in others)}) == 5
    assert (
        failed(JOB, "INTERNAL_ERROR", "x", 1).message_id
        == failed(JOB, "GENERATION_FAILED", "y", 2).message_id
    )
