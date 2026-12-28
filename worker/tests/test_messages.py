import json

import pytest
from beats import make_beat
from job_requests import before_drums, before_kits, render_message, request_body, request_message
from test_contracts import CONTRACTS, load, validator

from usul_worker.beat.model import BARS, Tempo, TempoUnit
from usul_worker.messages import (
    InvalidMessageError,
    StoredBeat,
    StoredFile,
    completed,
    failed,
    progressed,
    read_request,
)

JOB = "3f0c2b7e-6d0f-4c7a-9b53-0f6f0f1c2a11"


def vars_of(drums):
    return {"style": drums.style, "model": drums.model}


def examples(kind):
    return sorted((CONTRACTS / "examples" / "beat.job.requested.v4" / kind).glob("*.json"))


@pytest.mark.parametrize("path", examples("valid"), ids=lambda path: path.stem)
def test_valid_examples_are_read(path):
    request = read_request(path.read_bytes())
    payload = load(path)["payload"]
    assert float(request.tempo.quarter_bpm) == payload["bpm"]
    assert (request.seed, request.density) == (payload["seed"], payload["density"])
    assert payload["bars"] == BARS
    assert (request.kit, request.mix_preset) == (payload["kit"], payload["mixPreset"])
    assert (request.drums and vars_of(request.drums)) == payload["drums"]


@pytest.mark.parametrize("make", [request_message, lambda: render_message(make_beat())])
def test_requests_without_drums_mean_the_trap_rules(make):
    message = make()
    request = read_request(before_drums(message))
    assert request == read_request(json.dumps(message).encode())
    assert request.drums is None


@pytest.mark.parametrize("make", [request_message, lambda: render_message(make_beat())])
def test_requests_without_a_kit_get_the_first_kit(make):
    message = make()
    request = read_request(before_kits(message))
    assert request == read_request(json.dumps(message).encode())
    assert (request.kit, request.mix_preset) == ("synth-basic", None)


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
        request_body(bpm=float("nan")),
        request_body(density=float("nan")),
        request_body().replace(b"110", b"1e999"),
    ],
)
def test_broken_bodies_are_refused(body):
    with pytest.raises(InvalidMessageError):
        read_request(body)


def test_half_quarter_notes_become_eighth_notes():
    assert read_request(request_body(bpm=110.0)).tempo == Tempo(110, TempoUnit.QUARTER)
    assert read_request(request_body(bpm=110.5)).tempo == Tempo(221, TempoUnit.EIGHTH)


def test_events_fit_their_contracts():
    request = read_request(request_body())
    file = StoredFile(f"jobs/{request.job_id}/beat.mid", "audio/midi", 1, "ab" * 32)
    wav = StoredFile(f"jobs/{request.job_id}/beat.wav", "audio/wav", 1, "ab" * 32)
    for event in (
        progressed(request.job_id, "GENERATING", 1),
        completed(request, StoredBeat(file, wav)),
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
