"""The service with a real RabbitMQ and a real SeaweedFS. The test plays the backend."""

import json
import os
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from uuid import uuid4

import pika
import pytest
from job_requests import song_message, stems_message
from pydantic import SecretStr
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import HttpWaitStrategy, LogMessageWaitStrategy

from usul_worker import service as service_module
from usul_worker.config import Settings
from usul_worker.job import JobError
from usul_worker.service import EXCHANGE, REQUEST_QUEUE, Service
from usul_worker.song_job import SongFiles, SongMaker
from usul_worker.storage import S3Store

EVENTS, DEAD = "events", "dead"
MAX_ATTEMPTS = 3


@pytest.fixture(scope="module")
def infrastructure():
    # The same versions and options as docker-compose.yml.
    rabbit = (
        DockerContainer("rabbitmq:4.4.2-management-alpine")
        .with_exposed_ports(5672)
        .waiting_for(LogMessageWaitStrategy("Server startup complete"))
    )
    s3 = (
        DockerContainer("chrislusf/seaweedfs:4.59")
        .with_exposed_ports(8333)
        .with_env("AWS_ACCESS_KEY_ID", "test")
        .with_env("AWS_SECRET_ACCESS_KEY", "test-secret")
        .with_command(
            "server -dir=/data -ip.bind=0.0.0.0 -master.volumeSizeLimitMB=1024 -volume.max=100 "
            "-filer -s3 -s3.port=8333"
        )
        .waiting_for(HttpWaitStrategy(8333, "/healthz"))
    )
    with ThreadPoolExecutor() as pool:
        list(pool.map(lambda container: container.start(), (rabbit, s3)))
    yield rabbit, s3
    rabbit.stop()
    s3.stop()


@pytest.fixture
def settings(infrastructure):
    rabbit, s3 = infrastructure
    return Settings(
        _env_file=None,
        rabbitmq_host=rabbit.get_container_host_ip(),
        rabbitmq_port=rabbit.get_exposed_port(5672),
        rabbitmq_user="guest",
        rabbitmq_password="guest",
        s3_host=s3.get_container_host_ip(),
        s3_port=s3.get_exposed_port(8333),
        s3_access_key="test",
        s3_secret_key="test-secret",
        s3_bucket=f"test-{uuid4()}",
        job_max_attempts=MAX_ATTEMPTS,
    )


@pytest.fixture
def broker(settings):
    credentials = pika.PlainCredentials("guest", "guest")
    parameters = pika.ConnectionParameters(
        settings.rabbitmq_host, settings.rabbitmq_port, credentials=credentials
    )
    with pika.Connection(parameters) as connection:
        yield Broker(connection.channel())


class Broker:
    def __init__(self, channel):
        self.channel = channel
        for queue in (REQUEST_QUEUE, EVENTS, DEAD):
            channel.queue_delete(queue)
        channel.exchange_declare(EXCHANGE, "direct", durable=True)
        for queue in (EVENTS, DEAD):
            channel.queue_declare(queue, durable=True, arguments={"x-queue-type": "quorum"})
        for kind in ("job.progressed.v1", "job.previewed.v1", "job.completed.v3", "job.failed.v1"):
            channel.queue_bind(EVENTS, EXCHANGE, f"beat.{kind}")
        channel.queue_bind(EVENTS, EXCHANGE, "beat.stems.finished.v1")

    def declare_requests(self):
        """Like RabbitTopology in the backend, with a shorter delay."""
        arguments = {
            "x-queue-type": "quorum",
            "x-delivery-limit": MAX_ATTEMPTS - 1,
            "x-delayed-retry-type": "failed",
            "x-delayed-retry-min": 200,
            "x-delayed-retry-max": 400,
            "x-dead-letter-exchange": "",
            "x-dead-letter-routing-key": DEAD,
        }
        self.channel.queue_declare(REQUEST_QUEUE, durable=True, arguments=arguments)

    def send(self, message):
        body = message if isinstance(message, bytes) else json.dumps(message).encode()
        self.channel.basic_publish("", REQUEST_QUEUE, body)

    def events_until(self, last, timeout=20):
        events = []
        while not events or not events[-1]["type"].startswith(f"beat.job.{last}."):
            events.append(json.loads(self.next(EVENTS, timeout)[1]))
        return events

    def next(self, queue, timeout=10):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            method, properties, body = self.channel.basic_get(queue, auto_ack=True)
            if method:
                return properties, body
            time.sleep(0.02)
        pytest.fail(f"nothing arrived in {queue}")

    def is_empty(self, queue):
        return self.channel.basic_get(queue, auto_ack=True)[0] is None


def steps(events):
    return [(event["payload"].get("state") or event["type"].split(".")[2]) for event in events]


def fake_song(is_loop=False):
    """Small files, with the description that the storage reads back."""

    def digest(content):
        return {"sha256": sha256(content).hexdigest()}

    metadata = {
        "bpm": 170,
        "key": "F#",
        "midi": digest(b"midi"),
        "wav": digest(b"wav"),
        "loop": None if is_loop else digest(b"loop"),
    }
    return SongFiles(170, "F#", b"midi", b"wav", None if is_loop else b"loop", json.dumps(metadata).encode())


class SlowMaker:
    """Makes the fake files, later. Counts its songs."""

    def __init__(self, seconds=0):
        self.seconds = seconds
        self.calls = 0
        self.started = threading.Event()

    def loop(self, request, style):
        return b"loop"

    def tempo_and_key(self, request, style):
        return 170, "F#"

    def song(self, request, style, loop):
        self.calls += 1
        self.started.set()
        time.sleep(self.seconds)
        return fake_song(request.length == "loop")

    def stems(self, request, style, path):
        path.write_bytes(b"zip")
        return ["kick"]


@pytest.fixture
def start(settings):
    running = []

    def _start(store=None, maker=None, **changes):
        service = Service(
            settings.model_copy(update=changes), store or S3Store(settings), maker or SlowMaker()
        )
        thread = threading.Thread(target=service.run)
        thread.start()
        running.append((service, thread))
        return service, thread

    yield _start
    for service, thread in running:
        service.stop()
        thread.join(30)
        assert not thread.is_alive()


def test_request_becomes_files_and_events(broker, start, settings):
    broker.declare_requests()
    start(maker=SongMaker())
    message = song_message()
    broker.send(message)
    events = broker.events_until("completed", timeout=120)
    assert steps(events) == ["GENERATING", "RENDERING", "completed"]
    assert {event["jobId"] for event in events} == {message["jobId"]}

    # The bucket did not exist, so the worker has created it.
    store = S3Store(settings)
    artifacts = events[-1]["payload"]["artifacts"]
    assert artifacts.pop("loop") is None
    content_types = {"midi": "audio/midi", "wav": "audio/wav"}
    for name, content_type in content_types.items():
        artifact = artifacts[name]
        response = store._s3.get_object(Bucket=settings.s3_bucket, Key=artifact["key"])
        content = response["Body"].read()
        assert response["ContentType"] == content_type
        assert (len(content), sha256(content).hexdigest()) == (artifact["sizeBytes"], artifact["sha256"])


def test_a_song_reports_its_loop_first_and_stems_when_asked(broker, start):
    broker.declare_requests()
    start()
    message = song_message(length="2min")
    broker.send(message)
    events = broker.events_until("completed")
    assert steps(events) == ["GENERATING", "RENDERING", "previewed", "completed"]

    broker.send(stems_message() | {"jobId": message["jobId"]})
    finished = json.loads(broker.next(EVENTS)[1])
    assert finished["type"] == "beat.stems.finished.v1"
    assert finished["payload"]["errorCode"] is None
    assert finished["payload"]["stems"]["key"] == f"jobs/{message['jobId']}/stems.zip"

    broker.send(stems_message(styleId="waltz"))
    assert json.loads(broker.next(EVENTS)[1])["payload"] == {"stems": None, "errorCode": "INVALID_REQUEST"}


def test_same_request_twice_is_rendered_once(broker, start):
    broker.declare_requests()
    maker = SlowMaker(0)
    start(maker=maker)
    message = song_message()
    broker.send(message)
    broker.send(message)
    first = broker.events_until("completed")
    second = broker.events_until("completed")
    assert steps(second) == ["completed"]
    assert second[0]["messageId"] == first[-1]["messageId"]
    assert second[0]["payload"] == first[-1]["payload"]
    assert maker.calls == 1


def test_slow_render_does_not_stop_heartbeats(broker, start, monkeypatch):
    """The broker closes a connection that is silent for two heartbeats, here 4 seconds."""
    monkeypatch.setattr(service_module, "HEARTBEAT", 2)
    broker.declare_requests()
    maker = SlowMaker(9)
    start(maker=maker)
    broker.send(song_message())
    events = broker.events_until("completed")
    assert [event["payload"].get("attempt") for event in events] == [1, 1, None]
    assert maker.calls == 1


class FailingStore:
    def __init__(self, failures, settings):
        self.failures = failures
        self.times = []
        self._store = S3Store(settings)

    def find(self, job_id):
        self.times.append(time.monotonic())
        if len(self.times) <= self.failures:
            raise JobError("STORAGE_FAILED", "down", transient=True)
        return self._store.find(job_id)

    def __getattr__(self, name):
        return getattr(self._store, name)


def test_transient_errors_are_retried_with_a_rising_delay(broker, start, settings):
    broker.declare_requests()
    store = FailingStore(MAX_ATTEMPTS - 1, settings)
    start(store=store)
    broker.send(song_message())
    events = broker.events_until("completed")
    assert events[0]["payload"]["attempt"] == MAX_ATTEMPTS
    first, second = (later - earlier for earlier, later in zip(store.times, store.times[1:], strict=False))
    assert first >= 0.19
    assert second >= 0.39


def test_last_attempt_reports_the_failure(broker, start, settings):
    broker.declare_requests()
    start(store=FailingStore(99, settings))
    broker.send(song_message())
    (event,) = broker.events_until("failed")
    assert event["payload"] == {"errorCode": "STORAGE_FAILED", "message": "down", "attempts": MAX_ATTEMPTS}
    time.sleep(0.5)
    assert broker.is_empty(REQUEST_QUEUE)
    assert broker.is_empty(DEAD)


def test_permanent_errors_are_not_retried(broker, start):
    broker.declare_requests()
    start()
    broker.send(song_message(styleId="waltz"))
    events = broker.events_until("failed")
    assert steps(events) == ["GENERATING", "failed"]
    assert events[-1]["payload"]["errorCode"] == "INVALID_REQUEST"
    assert events[-1]["payload"]["attempts"] == 1


def test_unreadable_request_is_dead_lettered_and_the_next_one_works(broker, start):
    broker.declare_requests()
    start()
    broker.send(b"\x00 not json")
    broker.send(song_message())
    properties, body = broker.next(DEAD)
    assert body == b"\x00 not json"
    assert properties.headers["x-first-death-reason"] == "rejected"
    broker.events_until("completed")


def test_marker_counts_only_with_every_file(settings):
    store = S3Store(settings)
    job_id = str(uuid4())
    assert store.find(job_id) is None
    store.save(job_id, fake_song())
    found = store.find(job_id)
    assert (found.bpm, found.wav.size, found.loop.size) == (170, 3, 4)
    store._s3.delete_object(Bucket=settings.s3_bucket, Key=found.loop.key)
    assert store.find(job_id) is None


def test_unreachable_storage_is_a_transient_error(settings):
    store = S3Store(settings.model_copy(update={"s3_port": 1}))
    with pytest.raises(JobError) as error:
        store.find(str(uuid4()))
    assert error.value.transient
    assert "127.0.0.1" not in str(error.value)
    assert "localhost" not in str(error.value)


def test_lost_connection_does_not_lose_or_repeat_the_work(broker, start, infrastructure):
    broker.declare_requests()
    maker = SlowMaker(5)
    start(maker=maker)
    rabbit = infrastructure[0]
    pids = []
    while not pids:
        listing = rabbit.exec(["rabbitmqctl", "-q", "list_connections", "pid", "client_properties"])
        lines = listing.output.decode().splitlines()
        pids = [line.split("\t")[0] for line in lines if '"usul-worker"' in line]
    broker.send(song_message())
    assert maker.started.wait(10)
    assert rabbit.exec(["rabbitmqctl", "-q", "close_connection", pids[0], "test"]).exit_code == 0
    assert maker.calls == 1, "the connection must be lost while the job runs"
    # The first attempt still stores its files. The second one finds them and only sends the result.
    events = broker.events_until("completed")
    assert steps(events) == ["GENERATING", "RENDERING", "completed"]
    assert maker.calls == 1
    time.sleep(0.5)
    assert broker.is_empty(REQUEST_QUEUE)


def test_stop_finishes_the_current_job(broker, start):
    broker.declare_requests()
    maker = SlowMaker(1.5)
    service, thread = start(maker=maker)
    broker.send(song_message())
    broker.send(song_message())
    assert maker.started.wait(10)
    service.stop()
    thread.join(15)
    assert not thread.is_alive()
    broker.events_until("completed")
    _properties, _body = broker.next(REQUEST_QUEUE)
    assert maker.calls == 1


def test_stop_returns_a_job_that_takes_too_long(broker, start):
    broker.declare_requests()
    maker = SlowMaker(5)
    service, thread = start(maker=maker, worker_shutdown_grace=0.2)
    broker.send(song_message())
    assert maker.started.wait(10)
    service.stop()
    thread.join(15)
    properties, _body = broker.next(REQUEST_QUEUE, 3)
    assert "x-delivery-count" not in properties.headers, "a shutdown is not a failed attempt"


def test_stuck_render_ends_the_process_and_counts_as_a_failed_attempt(broker, start, settings):
    """The guard ends the whole process, so the worker needs its own one here."""
    assert Settings.model_fields["worker_job_timeout"].default == 900
    broker.declare_requests()
    environment = os.environ | {
        name.upper(): value.get_secret_value() if isinstance(value, SecretStr) else str(value)
        for name, value in settings.model_copy(update={"worker_job_timeout": 1})
    }
    broker.send(song_message())
    worker = subprocess.run(
        [sys.executable, Path(__file__).with_name("stuck_worker.py")],
        env=environment,
        capture_output=True,
        encoding="utf-8",
        timeout=30,
    )
    assert worker.returncode == 70, worker.stdout + worker.stderr
    assert "The job takes longer than 1.0 s" in worker.stdout

    start()
    events = broker.events_until("completed")
    assert steps(events) == ["GENERATING", "RENDERING", "GENERATING", "RENDERING", "completed"]
    assert [event["payload"].get("attempt") for event in events] == [1, 1, 2, 2, None]


def test_worker_waits_for_a_queue_that_does_not_exist_yet(broker, start):
    start()
    time.sleep(1.5)
    broker.declare_requests()
    broker.send(song_message())
    broker.events_until("completed")
