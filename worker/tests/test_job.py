import io
import json
import re
import zipfile
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

import numpy as np
import pytest
from job_requests import song_body
from mido import MidiFile
from test_contracts import validator

from usul_worker import job
from usul_worker.job import JobError, JobProcessor
from usul_worker.messages import StoredFile, StoredSong, read_request
from usul_worker.song_job import SongFiles, make_song
from usul_worker.style_file import load_style
from usul_worker.wav import decode_wav


class MemoryStore:
    def __init__(self):
        self.songs = {}
        self.stems = {}

    def find(self, job_id):
        return self._stored(job_id) if job_id in self.songs else None

    def save(self, job_id, song):
        self.songs[job_id] = song
        self.stems[job_id] = song.stems.read_bytes()
        return self._stored(job_id)

    def _stored(self, job_id):
        song = self.songs[job_id]

        def file(name, content_type, content):
            key = f"jobs/{job_id}/{name}"
            return StoredFile(key, content_type, len(content), sha256(content).hexdigest())

        return StoredSong(
            song.bpm,
            song.key,
            file("beat.mid", "audio/midi", song.midi),
            file("beat.wav", "audio/wav", song.wav),
            None if song.loop is None else file("loop.wav", "audio/wav", song.loop),
            file("stems.zip", "application/zip", self.stems[job_id]),
        )


def fake(request, style, stems):
    stems.write_bytes(b"zip")
    return SongFiles(170, "F#", b"midi", b"wav", None, stems, b"{}")


@pytest.fixture
def events():
    return []


def types(events):
    return [json.loads(event.body)["payload"].get("state") or event.type.split(".")[2] for event in events]


def test_a_loop_has_midi_wav_stems_and_its_description(events):
    store = MemoryStore()
    request = read_request(song_body(bpm=170, key="F#"))
    JobProcessor(store, events.append).process(request, 1)

    assert types(events) == ["GENERATING", "RENDERING", "completed"]
    for event in events:
        assert list(validator(event.type).iter_errors(json.loads(event.body))) == []
    song = store.songs[request.job_id]
    assert (song.bpm, song.key, song.loop) == (170, "F#", None)
    metadata = json.loads(song.metadata)
    assert list(validator("beat.file.v5").iter_errors(metadata)) == []
    assert metadata["wav"]["sha256"] == sha256(song.wav).hexdigest()
    assert metadata["stems_zip"]["sha256"] == sha256(store.stems[request.job_id]).hexdigest()

    frames = len(decode_wav(song.wav))
    assert frames == round(8 * 240 / 170 * 44100)
    with zipfile.ZipFile(io.BytesIO(store.stems[request.job_id])) as archive:
        assert [name.split("-", 1)[1][:-4] for name in archive.namelist()] == metadata["stems"]
        stems = [decode_wav(archive.read(name)) for name in archive.namelist()]
    assert {len(stem) for stem in stems} == {frames}
    assert np.abs(sum(stems)).max() > 0.05
    assert MidiFile(file=io.BytesIO(song.midi)).length == pytest.approx(8 * 240 / 170, abs=0.01)


def test_the_same_request_gives_the_same_bytes(tmp_path):
    style = load_style("hard-weight-draft")
    request = read_request(song_body())
    first = make_song(request, style, None)
    again = make_song(request, style, None)
    assert (first.midi, first.wav, first.metadata) == (again.midi, again.wav, again.metadata)
    other = make_song(replace(request, seed=5), style, None)
    assert other.wav != first.wav
    assert first.stems is None and json.loads(first.metadata)["stems"] == []


def test_a_job_that_is_done_only_reports_again(events):
    store = MemoryStore()
    calls = []

    def maker(*arguments):
        calls.append(arguments)
        return fake(*arguments)

    request = read_request(song_body())
    processor = JobProcessor(store, events.append, maker)
    processor.process(request, 1)
    first = events[-1]
    events.clear()
    processor.process(request, 2)
    assert len(calls) == 1
    assert types(events) == ["completed"]
    assert events[0].message_id == first.message_id


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"styleId": "waltz"}, "INVALID_REQUEST"),
        ({"bpm": 100}, "INVALID_REQUEST"),
        ({"modelVersion": "rule-v1"}, "INVALID_REQUEST"),
    ],
)
def test_requests_that_cannot_be_made_fail_for_good(events, changes, code):
    with pytest.raises(JobError) as error:
        JobProcessor(MemoryStore(), events.append, fake).process(read_request(song_body(**changes)), 1)
    assert (error.value.code, error.value.transient) == (code, False)


@pytest.mark.parametrize(
    ("raised", "code", "transient"),
    [
        (OSError("disk"), "INTERNAL_ERROR", True),
        (MemoryError(), "INTERNAL_ERROR", True),
        (ValueError("bug"), "RENDERING_FAILED", False),
    ],
)
def test_errors_while_rendering(events, raised, code, transient):
    def broken(*_):
        raise raised

    with pytest.raises(JobError) as error:
        JobProcessor(MemoryStore(), events.append, broken).process(read_request(song_body()), 1)
    assert (error.value.code, error.value.transient) == (code, transient)
    assert "disk" not in str(error.value)


def test_every_reason_the_worker_gives_is_in_the_contract():
    """The backend refuses a message with a code that the frozen schema does not know."""
    source = "".join(path.read_text(encoding="utf-8") for path in Path(job.__file__).parent.glob("*.py"))
    codes = set(re.findall(r'JobError\(\s*"([A-Z_]+)"', source))
    schema = validator("beat.job.failed.v1").schema
    assert codes and codes <= set(schema["properties"]["payload"]["properties"]["errorCode"]["enum"])
