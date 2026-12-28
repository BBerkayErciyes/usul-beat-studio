import json
import subprocess
import sys
from hashlib import sha256

import pytest
from beats import DARBUKA, ROMAN, make_beat
from job_requests import render_body, request_body
from test_contracts import validator

from usul_worker import job as job_module
from usul_worker.catalog import catalog, service_kit
from usul_worker.cli import main
from usul_worker.export import encode_beat
from usul_worker.job import JobError, JobProcessor
from usul_worker.messages import StoredBeat, StoredFile, read_request
from usul_worker.sampler import Sampler
from usul_worker.usul_template import load_usul


class MemoryStore:
    def __init__(self):
        self.beats = {}
        self.kits = set()

    def find(self, job_id):
        return self._stored(job_id) if job_id in self.beats else None

    def save(self, job_id, beat):
        self.beats[job_id] = beat
        return self._stored(job_id)

    def keep_kit(self, kit):
        self.kits.add(kit.sha256)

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
    return JobProcessor(
        store, lambda name: Sampler(kit if name == "synth-basic" else service_kit(name)), events.append
    )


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
        ({"kit": "synth-clay"}, "INVALID_REQUEST"),
        ({"kit": "darbuka-deep", "mixPreset": "trap-v3-1"}, "INVALID_REQUEST"),
        ({"usulId": DARBUKA, "bpm": 95, "mixPreset": "trap-v3-1"}, "INVALID_REQUEST"),
        ({"usulId": DARBUKA, "bpm": 95, "kit": "darbuka-deep", "mixPreset": "trap-v9-1"}, "INVALID_REQUEST"),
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


@pytest.mark.parametrize("usul_id", [ROMAN, DARBUKA])
def test_unchanged_edit_makes_the_same_files(processor, store, events, kit, usul_id):
    original = encode_beat(make_beat(usul_id, seed=9), Sampler(kit))
    request = read_request(render_body(make_beat(usul_id, seed=9)))
    processor.process(request, 1)
    assert steps(events) == [("progressed", "RENDERING", 1), ("completed", None, None)]
    beat = store.beats[request.job_id]
    assert (beat.midi, beat.wav) == (original.midi, original.wav)
    assert store.kits == {kit.sha256}


@pytest.mark.parametrize("usul_id", [ROMAN, DARBUKA])
@pytest.mark.parametrize("kit_id", catalog().offered)
def test_a_new_beat_and_its_unchanged_edit_are_equal_with_every_kit(processor, store, usul_id, kit_id):
    preset = catalog().preset_for(load_usul(usul_id), kit_id)
    sound = {"kit": kit_id, "mixPreset": preset and preset.id}
    beat = make_beat(usul_id, bpm=95, seed=9)
    new = read_request(request_body(usulId=usul_id, bpm=95, seed=9, **sound))
    again = read_request(render_body(beat, **sound))
    processor.process(new, 1)
    processor.process(again, 1)
    first, second = store.beats[new.job_id], store.beats[again.job_id]
    assert (first.midi, first.wav) == (second.midi, second.wav)
    for metadata in (json.loads(first.metadata), json.loads(second.metadata)):
        assert metadata["kit"]["name"] == kit_id
        assert (metadata["preset"] or {}).get("id") == sound["mixPreset"]
        assert list(validator("beat.file.v3").iter_errors(metadata)) == []


@pytest.mark.parametrize("changes", [{"modelVersion": "rule-v2"}, {"usulId": ROMAN}])
def test_wrong_edits_are_permanent_errors(processor, store, changes):
    with pytest.raises(JobError) as error:
        processor.process(read_request(render_body(make_beat(DARBUKA), **changes)), 1)
    assert (error.value.code, error.value.transient) == ("INVALID_REQUEST", False)
    assert store.beats == {}
