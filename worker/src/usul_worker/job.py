"""One job from request to stored files. Knows neither the message broker nor the storage library."""

import logging
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol

from usul_worker import metrics
from usul_worker.beat.choice import NothingToPlay
from usul_worker.beat.style import Style
from usul_worker.messages import (
    Event,
    StemsRequest,
    StoredFile,
    StoredSong,
    completed,
    previewed,
    progressed,
    stems_finished,
)
from usul_worker.song_job import SONG_VERSION, RequestError, SongFiles, SongRequest, check
from usul_worker.style_file import OFFERED, load_style

LOG = logging.getLogger(__name__)


class JobError(Exception):
    """The job failed. The text goes into an event, so it names no host, path or library."""

    def __init__(self, code: str, text: str, *, transient: bool = False) -> None:
        super().__init__(text)
        self.code = code
        self.transient = transient


class SongStore(Protocol):
    """Raises a transient JobError when the storage does not answer."""

    def find(self, job_id: str) -> StoredSong | None:
        """The files of a job that was already completed."""
        ...

    def save(self, job_id: str, song: SongFiles) -> StoredSong: ...

    def save_loop(self, job_id: str, loop: bytes) -> StoredFile: ...

    def save_stems(self, job_id: str, path: Path) -> StoredFile: ...


class Maker(Protocol):
    """See SongMaker in song_job.py."""

    def loop(self, request: SongRequest, style: Style) -> bytes: ...

    def song(self, request: SongRequest, style: Style, loop: bytes) -> SongFiles: ...

    def stems(self, request: SongRequest, style: Style, path: Path) -> list[str]: ...

    def tempo_and_key(self, request: SongRequest, style: Style) -> tuple[int, str]: ...


class JobProcessor:
    def __init__(self, store: SongStore, publish: Callable[[Event], None], maker: Maker) -> None:
        self._store = store
        self._publish = publish
        self._make = maker

    def process(self, request: SongRequest, attempt: int) -> None:
        """Returns after the broker has confirmed the completed event."""
        stored = self._store.find(request.job_id)
        if stored:
            LOG.info("Files exist already, sending the result again")
        else:
            self._publish(progressed(request.job_id, "GENERATING", attempt))
            style = self._style(request)
            self._publish(progressed(request.job_id, "RENDERING", attempt))
            loop = self._render(self._make.loop, request, style)
            if request.length != "loop":  # It can be heard while the song is still being rendered.
                tempo, key = self._render(self._make.tempo_and_key, request, style)
                preview = self._store.save_loop(request.job_id, loop)
                self._publish(previewed(request.job_id, tempo, key, preview))
            files = self._render(self._make.song, request, style, loop)
            stored = self._store.save(request.job_id, files)
        self._publish(completed(request, stored))

    def process_stems(self, request: StemsRequest) -> None:
        style = self._style(request.song)
        with tempfile.TemporaryDirectory(prefix="stems-") as directory:
            path = Path(directory) / "stems.zip"
            self._render(self._make.stems, request.song, style, path)
            stored = self._store.save_stems(request.song.job_id, path)
        self._publish(stems_finished(request, stored))

    @staticmethod
    def _style(request: SongRequest) -> Style:
        if request.model_version != SONG_VERSION:
            raise JobError("INVALID_REQUEST", f"this worker is {SONG_VERSION}, not the requested version")
        if request.style_id not in OFFERED:
            raise JobError("INVALID_REQUEST", "there is no style with this id")
        try:
            style = load_style(request.style_id)
            check(request, style)
        except RequestError as error:
            raise JobError("INVALID_REQUEST", str(error)) from error
        except NothingToPlay as error:  # Depends on the seed, so the backend cannot know it.
            raise JobError("GENERATION_FAILED", str(error)) from error
        except (OSError, MemoryError) as error:
            raise JobError("INTERNAL_ERROR", "system error while generating", transient=True) from error
        except Exception as error:
            raise JobError("GENERATION_FAILED", "the style file is not valid") from error
        return style

    @staticmethod
    def _render[T](step: Callable[..., T], *arguments: Any) -> T:
        try:
            with metrics.RENDER_SECONDS.labels(getattr(step, "__name__", "step")).time():
                return step(*arguments)
        except (OSError, MemoryError) as error:
            raise JobError("INTERNAL_ERROR", "system error while rendering", transient=True) from error
        except Exception as error:
            raise JobError("RENDERING_FAILED", "the renderer failed") from error
