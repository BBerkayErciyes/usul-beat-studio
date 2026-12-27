import json
import subprocess
import sys
from hashlib import sha256

import pytest
from job_requests import request_body

from usul_worker import job as job_module
from usul_worker.cli import main
from usul_worker.job import JobError, JobProcessor
from usul_worker.messages import StoredBeat, StoredFile, read_request
from usul_worker.sampler import Sampler


class MemoryStore:
    def __init__(self):
        self.beats = {}

    def find(self, job_id):
        return self._stored(job_id) if job_id in self.beats else None

    def save(self, job_id, beat):
        self.beats[job_id] = beat
        return self._stored(job_id)

    def _stored(self, job_id):
        beat = self.beats[job_id]
        return StoredBeat(
            StoredFile(
                f"jobs/{job_id}/beat.mid", "audio/midi", len(beat.midi), sha256(beat.midi).hexdigest()
            ),
            StoredFile(f"jobs/{job_id}/beat.wav", "audio/wav", len(beat.wav), sha256(beat.wav).hexdigest()),
        )


@pytest.fixture
def store():
    return MemoryStore()


@pytest.fixture
def events():
    return []


@pytest.fixture
def processor(store, events, kit):
    return JobProcessor(store, Sampler(kit), events.append)


def steps(events):
    result = []
    for event in events:
        payload = json.loads(event.body)["payload"]
        result.append((event.type.split(".")[2], payload.get("state"), payload.get("attempt")))
    return result


@pytest.mark.parametrize(
    ("bpm", "arguments"),
    [
        (110, ["--tempo", "110", "--tempo-unit", "quarter"]),
        (110.5, ["--tempo", "221", "--tempo-unit", "eighth"]),
    ],
)
def test_job_makes_the_same_files_as_the_command_line(
    processor, store, events, kit_dir, tmp_path, bpm, arguments
):
    request = read_request(request_body(bpm=bpm, seed=9, density=0.7, variation=0.6, groove=0.3))
    processor.process(request, 2)
    assert steps(events) == [
        ("progressed", "GENERATING", 2),
        ("progressed", "RENDERING", 2),
        ("completed", None, None),
    ]

    options = ["--density", "0.7", "--variation", "0.6", "--groove", "0.3", "--seed", "9", "--name", "beat"]
    command = ["generate", "--usul", request.usul_id, *arguments, *options]
    assert main([*command, "--kit", str(kit_dir), "--out", str(tmp_path)]) == 0
    beat = store.beats[request.job_id]
    assert beat.midi == (tmp_path / "beat.mid").read_bytes()
    assert beat.wav == (tmp_path / "beat.wav").read_bytes()
    assert beat.metadata == (tmp_path / "beat.json").read_bytes()


def test_finished_job_is_not_rendered_again(processor, events, monkeypatch):
    request = read_request(request_body())
    processor.process(request, 1)
    first = events[-1]
    events.clear()
    monkeypatch.setattr(job_module, "encode_beat", lambda *_: pytest.fail("rendered again"))
    processor.process(request, 2)
    assert [event.message_id for event in events] == [first.message_id]


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"usulId": "waltz"}, "UNKNOWN_USUL"),
        ({"usulId": "example-9-8-2223"}, "UNKNOWN_USUL"),
        ({"modelVersion": "rule-v2"}, "INVALID_REQUEST"),
        ({"bpm": 200}, "INVALID_REQUEST"),
    ],
)
def test_wrong_requests_are_permanent_errors(processor, store, changes, code):
    with pytest.raises(JobError) as error:
        processor.process(read_request(request_body(**changes)), 1)
    assert (error.value.code, error.value.transient) == (code, False)
    assert store.beats == {}


@pytest.mark.parametrize(
    ("cause", "code", "transient"),
    [(ValueError("secret path"), "RENDERING_FAILED", False), (MemoryError(), "INTERNAL_ERROR", True)],
)
def test_render_errors_are_sorted(processor, monkeypatch, cause, code, transient):
    def broken(*_):
        raise cause

    monkeypatch.setattr(job_module, "encode_beat", broken)
    with pytest.raises(JobError) as error:
        processor.process(read_request(request_body()), 1)
    assert (error.value.code, error.value.transient) == (code, transient)
    assert "secret" not in str(error.value)


def test_job_logic_needs_no_broker_and_no_storage_library():
    code = "import sys, usul_worker.job; print({'pika', 'boto3', 'botocore'} & set(sys.modules))"
    result = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert result.stdout.strip() == "set()"
