"""RabbitMQ adapter: takes requests from the queue, runs the job, and settles the message.

Two channels are used on purpose. pika runs the callbacks of a channel, including publisher confirms, one
after another in one thread. A job that waits for a confirm on its own channel would wait forever.
"""

import logging
import os
import signal
import sys
import threading
import time
from collections.abc import Callable
from contextvars import ContextVar
from dataclasses import dataclass

import pika
from pika.exceptions import AMQPError
from prometheus_client import start_http_server

from usul_worker import metrics
from usul_worker.config import Settings
from usul_worker.engine import dsp
from usul_worker.job import JobError, JobProcessor, Maker, SongStore
from usul_worker.messages import (
    Event,
    InvalidMessageError,
    StemsRequest,
    failed,
    read_request,
    stems_finished,
)
from usul_worker.song_job import SONG_VERSION, SongMaker
from usul_worker.storage import S3Store
from usul_worker.team import Team

LOG = logging.getLogger(__name__)

EXCHANGE = "usul.messages"
REQUEST_QUEUE = "usul.worker.requests"
HEARTBEAT = 30
CONFIRM_TIMEOUT = 15
MAX_RECONNECT_DELAY = 15

_job_id: ContextVar[str] = ContextVar("job_id", default="-")


class PublishError(Exception):
    """The broker did not take the event."""


class Publisher:
    """Sends one event at a time and waits for the broker's confirm."""

    def __init__(self, channel) -> None:
        self._channel = channel
        self._answer = threading.Condition()
        self._tag: int | None = None
        self._confirmed: bool | None = None
        self._returned = False
        channel.add_on_return_callback(self._on_return)
        channel.confirm_delivery(self._on_confirm)

    def publish(self, event: Event) -> None:
        with self._answer:
            self._tag, self._confirmed, self._returned = None, None, False
        properties = pika.BasicProperties(
            content_type="application/json",
            delivery_mode=pika.DeliveryMode.Persistent,
            message_id=event.message_id,
            correlation_id=event.job_id,
            type=event.type,
        )
        try:
            self._channel.basic_publish(
                EXCHANGE, event.type, event.body, properties, mandatory=True, on_publish=self._on_publish
            )
        except AMQPError as error:
            raise PublishError(f"cannot publish {event.type}") from error

        deadline = time.monotonic() + CONFIRM_TIMEOUT
        with self._answer:
            while self._confirmed is None:
                if self._channel.is_closed or time.monotonic() > deadline:
                    raise PublishError(f"no confirm for {event.type}")
                self._answer.wait(0.25)
            if not self._confirmed or self._returned:
                raise PublishError(f"{event.type} was refused or has no queue")

    def _on_publish(self, tag: int) -> None:
        with self._answer:
            self._tag = tag

    def _on_confirm(self, frame) -> None:
        with self._answer:
            # A confirm of an earlier publish that timed out has a lower tag.
            if self._tag is not None and frame.method.delivery_tag >= self._tag:
                self._confirmed = isinstance(frame.method, pika.spec.Basic.Ack)
                self._answer.notify_all()

    def _on_return(self, _channel, _method, _properties, _body) -> None:
        with self._answer:
            self._returned = True


@dataclass(frozen=True, slots=True)
class Current:
    """The message that is being processed."""

    delivery_tag: int
    started: float


class Service:
    def __init__(
        self,
        settings: Settings,
        store: SongStore,
        maker: Maker,
        after_job: Callable[[], None] = lambda: None,
    ) -> None:
        self._settings = settings
        self._store = store
        self._maker = maker
        self._after_job = after_job
        self._stop = threading.Event()
        self._current: Current | None = None

    def stop(self, *_signal) -> None:
        self._stop.set()

    def run(self) -> None:
        """Consume until stop() is called. Connects again whenever the connection is lost."""
        delay = 1
        while not self._stop.is_set():
            started = time.monotonic()
            try:
                self._consume()
            except (AMQPError, OSError, TimeoutError) as error:
                LOG.warning("Not connected: %s", error or type(error).__name__)
            self._wait_for_lost_job()
            if time.monotonic() - started > 60:
                delay = 1
            self._stop.wait(delay)
            delay = min(delay * 2, MAX_RECONNECT_DELAY)

    def _wait_for_lost_job(self) -> None:
        """A job survives its connection. It must end before the next one starts in another thread."""
        while self._current and not self._stop.is_set():
            self._exit_if_job_hangs()
            time.sleep(0.05)

    def _consume(self) -> None:
        settings = self._settings
        lost = threading.Event()
        connection = pika.Connection(
            pika.ConnectionParameters(
                settings.rabbitmq_host,
                settings.rabbitmq_port,
                credentials=pika.PlainCredentials(
                    settings.rabbitmq_user, settings.rabbitmq_password.get_secret_value()
                ),
                heartbeat=HEARTBEAT,
                blocked_connection_timeout=60,
                client_properties={"connection_name": "usul-worker"},
            ),
            on_close_callback=lambda *_: lost.set(),
        )
        try:
            publisher = Publisher(connection.channel())
            channel = connection.channel()
            # The backend declares the queue. If it is not there yet, this raises and run() tries again.
            channel.queue_declare(REQUEST_QUEUE, passive=True)
            channel.basic_qos(prefetch_count=1)
            channel.add_on_cancel_callback(lambda _frame: lost.set())
            consumer = channel.basic_consume(
                REQUEST_QUEUE, lambda *delivery: self._on_request(publisher, *delivery)
            )
            LOG.info("Waiting for requests, %s", SONG_VERSION)
            metrics.CONNECTED.set(1)
            while not self._stop.wait(0.5):
                self._exit_if_job_hangs()
                if lost.is_set() or channel.is_closed:
                    LOG.warning("Connection or queue lost")
                    return
            self._finish(channel, consumer)
        finally:
            metrics.CONNECTED.set(0)
            connection.abort(timeout=2)

    def _finish(self, channel, consumer: str) -> None:
        """Take no new message. Let the current job end, or give its message back."""
        LOG.info("Stopping")
        channel.basic_cancel(consumer)
        deadline = time.monotonic() + self._settings.worker_shutdown_grace
        while self._current and time.monotonic() < deadline:
            time.sleep(0.05)
        if current := self._current:
            LOG.warning("The job did not finish in time, the message goes back to the queue")
            # basic.nack does not count towards the delivery limit. A lost connection would.
            channel.basic_nack(current.delivery_tag, requeue=True)

    def _exit_if_job_hangs(self) -> None:
        current = self._current
        if current and time.monotonic() - current.started > self._settings.worker_job_timeout:
            LOG.critical(
                "The job takes longer than %s s, the process ends", self._settings.worker_job_timeout
            )
            logging.shutdown()
            # A thread cannot be stopped. The broker counts the lost connection as a failed delivery.
            os._exit(70)

    def _on_request(self, publisher: Publisher, channel, method, properties, body: bytes) -> None:
        tag = method.delivery_tag
        if self._stop.is_set():
            channel.basic_nack(tag, requeue=True)
            return
        attempt = int((properties.headers or {}).get("x-delivery-count", 0)) + 1
        self._current = Current(tag, time.monotonic())
        try:
            outcome = self._handle(publisher, channel, tag, body, attempt)
            metrics.JOBS.labels(outcome).inc()
        except AMQPError as error:
            LOG.warning("Connection lost before the message was settled, it will come again: %s", error)
        finally:
            _job_id.set("-")
            self._current = None

    def _handle(self, publisher: Publisher, channel, tag: int, body: bytes, attempt: int) -> str:
        try:
            request = read_request(body)
        except InvalidMessageError as error:
            LOG.error("Invalid request goes to the dead letter queue: %s", error)
            channel.basic_reject(tag, requeue=False)
            return "rejected"

        wants_stems = isinstance(request, StemsRequest)
        song = request.song if isinstance(request, StemsRequest) else request
        _job_id.set(song.job_id)
        what = "stems of " if wants_stems else ""
        LOG.info("Attempt %d: %s%s, %s, seed %d", attempt, what, song.style_id, song.length, song.seed)
        started = time.monotonic()
        try:
            try:
                processor = JobProcessor(self._store, publisher.publish, self._maker)
                if isinstance(request, StemsRequest):
                    processor.process_stems(request)
                else:
                    processor.process(request, attempt)
                outcome = "completed"
            except JobError as error:
                LOG.warning(
                    "%s: %s", error.code, error, exc_info=error.__cause__ if not error.transient else None
                )
                if error.transient and attempt < self._settings.job_max_attempts:
                    # basic.reject counts towards the delivery limit, and the queue delays the message.
                    channel.basic_reject(tag, requeue=True)
                    return "retried"
                publisher.publish(
                    stems_finished(request, None, error.code)
                    if isinstance(request, StemsRequest)
                    else failed(request.job_id, error.code, str(error), attempt)
                )
                outcome = "failed"
        except PublishError as error:
            LOG.warning("%s, the message goes back to the queue", error)
            channel.basic_reject(tag, requeue=True)
            return "retried"
        channel.basic_ack(tag)
        LOG.info("Done after %.1f s: %s", time.monotonic() - started, outcome)
        self._after_job()
        return outcome


class _JobIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.job = _job_id.get()
        return True


def configure_logging() -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.addFilter(_JobIdFilter())
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)5s [job=%(job)s] %(name)s: %(message)s",
        handlers=[handler],
    )
    # Its own messages name every reconnect step.
    logging.getLogger("pika").setLevel(logging.CRITICAL)


def main() -> None:
    configure_logging()
    settings = Settings()
    dsp.threads = 3
    team = Team(settings.worker_pieces_dir, settings.worker_processes, settings.worker_pieces_mb * 1_000_000)
    service = Service(settings, S3Store(settings), SongMaker(team), team.trim)
    signal.signal(signal.SIGTERM, service.stop)
    signal.signal(signal.SIGINT, service.stop)
    start_http_server(settings.worker_metrics_port, settings.worker_metrics_host)
    team.start()
    service.run()
    team.close()


if __name__ == "__main__":
    main()
