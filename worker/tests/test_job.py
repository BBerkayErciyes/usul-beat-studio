import io
import json
import re
import zipfile
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

import numpy as np
import pytest
from job_requests import song_body, stems_message
from mido import MidiFile
from test_contracts import validator

from usul_worker import job
from usul_worker.beat.choice import CHOICES, LAYERS
from usul_worker.job import JobError, JobProcessor
from usul_worker.messages import StoredFile, StoredSong, read_request
from usul_worker.pieces import OneBench
from usul_worker.song_job import SongFiles, SongMaker, make_song
from usul_worker.style_file import load_style
from usul_worker.wav import decode_wav


class MemoryStore:
    def __init__(self):
        self.songs = {}
        self.loops = {}
        self.stems = {}

    def find(self, job_id):
        return self._stored(job_id) if job_id in self.songs else None

    def save(self, job_id, song):
        self.songs[job_id] = song
        return self._stored(job_id)

    def save_loop(self, job_id, loop):
        self.loops[job_id] = loop
        return self._file(job_id, "loop.wav", "audio/wav", loop)

    def save_stems(self, job_id, path):
        self.stems[job_id] = path.read_bytes()
        return self._file(job_id, "stems.zip", "application/zip", self.stems[job_id])

    @staticmethod
    def _file(job_id, name, content_type, content):
        key = f"jobs/{job_id}/{name}"
        return StoredFile(key, content_type, len(content), sha256(content).hexdigest())

    def _stored(self, job_id):
        song = self.songs[job_id]

        def file(*of):
            return self._file(job_id, *of)

        return StoredSong(
            song.bpm,
            song.key,
            file("beat.mid", "audio/midi", song.midi),
            file("beat.wav", "audio/wav", song.wav),
            None if song.loop is None else file("loop.wav", "audio/wav", song.loop),
        )


class FakeMaker:
    """Files at once. `raised` is what every step fails with."""

    def __init__(self, raised=None):
        self.raised = raised
        self.calls = []

    def _called(self, step):
        self.calls.append(step)
        if self.raised:
            raise self.raised

    def loop(self, request, style):
        self._called("loop")
        return b"loop"

    def tempo_and_key(self, request, style):
        return 170, "F#"

    def song(self, request, style, loop):
        self._called("song")
        return SongFiles(170, "F#", b"midi", b"wav", None if request.length == "loop" else loop, b"{}")

    def stems(self, request, style, path):
        self._called("stems")
        path.write_bytes(b"zip")
        return []


@pytest.fixture
def events():
    return []


def types(events):
    return [json.loads(event.body)["payload"].get("state") or event.type.split(".")[2] for event in events]


def test_a_loop_has_midi_wav_and_its_description_and_stems_when_asked(events):
    store = MemoryStore()
    request = read_request(song_body(bpm=170, key="F#"))
    processor = JobProcessor(store, events.append, SongMaker(OneBench()))
    processor.process(request, 1)

    assert types(events) == ["GENERATING", "RENDERING", "completed"]
    for event in events:
        assert list(validator(event.type).iter_errors(json.loads(event.body))) == []
    song = store.songs[request.job_id]
    assert (song.bpm, song.key, song.loop) == (170, "F#", None)
    metadata = json.loads(song.metadata)
    assert list(validator("beat.file.v8").iter_errors(metadata)) == []
    assert metadata["wav"]["sha256"] == sha256(song.wav).hexdigest()
    assert set(metadata["layers"].values()) == {"auto"}

    frames = len(decode_wav(song.wav))
    assert frames == round(8 * 240 / 170 * 44100)
    assert store.stems == {}
    events.clear()
    message = stems_message() | {"jobId": request.job_id}
    processor.process_stems(read_request(json.dumps(message).encode()))
    (finished,) = events
    assert list(validator(finished.type).iter_errors(json.loads(finished.body))) == []
    with zipfile.ZipFile(io.BytesIO(store.stems[request.job_id])) as archive:
        names = [name.split("-", 1)[1][:-4] for name in archive.namelist()]
        assert {"kick", "snare", "hats", "808"} <= set(names)
        stems = [decode_wav(archive.read(name)) for name in archive.namelist()]
    assert {len(stem) for stem in stems} == {frames}
    assert np.abs(sum(stems)).max() > 0.05
    assert MidiFile(file=io.BytesIO(song.midi)).length == pytest.approx(8 * 240 / 170, abs=0.01)


def test_the_same_request_gives_the_same_bytes():
    style = load_style("hard-weight-draft")
    request = read_request(song_body())
    first = make_song(request, style)
    again = make_song(request, style)
    assert (first.midi, first.wav, first.metadata) == (again.midi, again.wav, again.metadata)
    other = make_song(replace(request, seed=5), style)
    assert other.wav != first.wav


def test_the_loop_of_a_song_is_reported_before_the_song(events):
    store = MemoryStore()
    request = read_request(song_body(length="2min"))
    JobProcessor(store, events.append, FakeMaker()).process(request, 1)
    assert types(events) == ["GENERATING", "RENDERING", "previewed", "completed"]
    for event in events:
        assert list(validator(event.type).iter_errors(json.loads(event.body))) == []
    preview, done = (json.loads(event.body)["payload"] for event in events[2:])
    assert preview["loop"] == done["artifacts"]["loop"]


def test_a_job_that_is_done_only_reports_again(events):
    store = MemoryStore()
    maker = FakeMaker()
    request = read_request(song_body())
    processor = JobProcessor(store, events.append, maker)
    processor.process(request, 1)
    first = events[-1]
    events.clear()
    processor.process(request, 2)
    assert maker.calls == ["loop", "song"]
    assert types(events) == ["completed"]
    assert events[0].message_id == first.message_id


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"styleId": "waltz"}, "INVALID_REQUEST"),
        ({"bpm": 100}, "INVALID_REQUEST"),
        ({"modelVersion": "rule-v1"}, "INVALID_REQUEST"),
        # Its hook has no atmosphere of its own, so everything else is off and nothing is heard.
        (
            {
                "styleId": "boom-bap-draft",
                "bpm": None,
                "layers": dict.fromkeys(CHOICES, "auto") | dict.fromkeys(set(LAYERS) - {"atmosphere"}, "off"),
            },
            "GENERATION_FAILED",
        ),
        ({"layers": dict.fromkeys(CHOICES, "auto") | {"kick": "kick-of-another-style"}}, "INVALID_REQUEST"),
    ],
)
def test_requests_that_cannot_be_made_fail_for_good(events, changes, code):
    with pytest.raises(JobError) as error:
        JobProcessor(MemoryStore(), events.append, FakeMaker()).process(read_request(song_body(**changes)), 1)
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
    with pytest.raises(JobError) as error:
        JobProcessor(MemoryStore(), events.append, FakeMaker(raised)).process(read_request(song_body()), 1)
    assert (error.value.code, error.value.transient) == (code, transient)
    assert "disk" not in str(error.value)


def test_every_reason_the_worker_gives_is_in_the_contract():
    """The backend refuses a message with a code that the frozen schema does not know."""
    source = "".join(path.read_text(encoding="utf-8") for path in Path(job.__file__).parent.glob("*.py"))
    codes = set(re.findall(r'JobError\(\s*"([A-Z_]+)"', source))
    schema = validator("beat.job.failed.v1").schema
    assert codes and codes <= set(schema["properties"]["payload"]["properties"]["errorCode"]["enum"])
