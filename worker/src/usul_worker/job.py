"""One job from request to stored files. Knows neither the message broker nor the storage library."""

import logging
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Protocol

from usul_worker import metrics
from usul_worker.beat.style import Style
from usul_worker.messages import Event, StoredSong, completed, progressed
from usul_worker.song_job import SONG_VERSION, RequestError, SongFiles, SongRequest, check, make_song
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


Maker = Callable[[SongRequest, Style, Path], SongFiles]


class JobProcessor:
    def __init__(self, store: SongStore, publish: Callable[[Event], None], maker: Maker = make_song) -> None:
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
            with tempfile.TemporaryDirectory(prefix="song-") as directory:
                files = self._render(request, style, Path(directory) / "stems.zip")
                stored = self._store.save(request.job_id, files)
        self._publish(completed(request, stored))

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
        except (OSError, MemoryError) as error:
            raise JobError("INTERNAL_ERROR", "system error while generating", transient=True) from error
        except Exception as error:
            raise JobError("GENERATION_FAILED", "the style file is not valid") from error
        return style

    def _render(self, request: SongRequest, style: Style, stems: Path) -> SongFiles:
        try:
            with metrics.RENDER_SECONDS.time():
                return self._make(request, style, stems)
        except (OSError, MemoryError) as error:
            raise JobError("INTERNAL_ERROR", "system error while rendering", transient=True) from error
        except Exception as error:
            raise JobError("RENDERING_FAILED", "the renderer failed") from error
