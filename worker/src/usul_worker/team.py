"""Renders pieces in several processes and keeps them in a folder.

The folder is a cache: its files can be deleted at any time and cost only the time to render them again. It is
named after the code and the sounds that made them, so a change of the engine never finds old audio.
"""

import contextlib
import hashlib
import logging
import multiprocessing
import os
import signal
from collections.abc import Callable, Iterable
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from functools import cache
from pathlib import Path
from typing import Any
from uuid import uuid4

import numpy as np

import usul_worker
from usul_worker.engine.sounds import SOUNDS
from usul_worker.pieces import Load, Piece

LOG = logging.getLogger(__name__)


@cache
def fingerprint() -> str:
    """Of everything that turns a piece into samples."""
    package = Path(usul_worker.__file__).parent
    code = [*(package / "engine").glob("*.py"), *(package / "beat").glob("*.py"), *package.glob("*.py")]
    digest = hashlib.sha256(np.__version__.encode())
    for file in sorted((*code, *SOUNDS.iterdir()), key=lambda file: file.as_posix()):
        digest.update(file.name.encode() + b"\0" + file.read_bytes())
    return digest.hexdigest()[:16]


class PieceStore:
    def __init__(self, root: Path) -> None:
        self._root = root
        self._folder = root / fingerprint()

    def _path(self, piece: Piece) -> Path:
        return self._folder / f"{piece.key}.npy"

    def has(self, piece: Piece) -> bool:
        path = self._path(piece)
        try:
            os.utime(path)  # Used now: the oldest are deleted first.
        except OSError:
            return False
        return True

    def load(self, piece: Piece) -> np.ndarray:
        try:
            return np.load(self._path(piece))
        except (OSError, ValueError, EOFError):  # Deleted or damaged meanwhile.
            stem = piece.render()
            self.save(piece, stem)
            return stem

    def save(self, piece: Piece, stem: np.ndarray) -> None:
        """A full disk makes the next render slower, but never fails a song."""
        path = self._path(piece)
        draft = path.with_name(f"{uuid4()}.tmp")
        try:
            self._folder.mkdir(parents=True, exist_ok=True)
            with draft.open("wb") as file:
                np.save(file, stem)
            draft.replace(path)
        except OSError as error:
            LOG.warning("A piece could not be kept: %s", type(error).__name__)
            with contextlib.suppress(OSError):
                draft.unlink(missing_ok=True)

    def trim(self, limit: int) -> None:
        """Deletes the pieces that were not used for the longest time until `limit` bytes are left."""
        files = []
        for path in self._root.glob("*/*"):
            try:
                files.append((path.stat().st_mtime, path.stat().st_size, path))
            except OSError:
                continue
        total = sum(size for _, size, _ in files)
        for _, size, path in sorted(files):
            if total <= limit:
                break
            try:
                path.unlink()
                total -= size
            except OSError:
                continue


_store: PieceStore | None = None


def _start(root: Path) -> None:
    global _store
    signal.signal(signal.SIGINT, signal.SIG_IGN)  # The parent decides when a process ends.
    _store = PieceStore(root)
    fingerprint()


def _render(piece: Piece) -> None:
    assert _store is not None
    if not _store.has(piece):
        _store.save(piece, piece.render())


def _call(function: Callable[[Load, Any], Any], item: Any) -> Any:
    assert _store is not None
    return function(_store.load, item)


class Team:
    """A Bench. `processes` is limited by memory: each one needs some hundred megabytes."""

    def __init__(self, root: Path, processes: int, limit: int) -> None:
        self._root = root
        self._processes = processes
        self._limit = limit
        self._store = PieceStore(root)
        self._pool: ProcessPoolExecutor | None = None

    def start(self) -> None:
        """Starts the processes now, so that the first song does not wait for them."""
        self._run(abs, range(self._processes))

    def prepare(self, pieces: Iterable[Piece]) -> None:
        missing = {piece.key: piece for piece in pieces if not self._store.has(piece)}
        # The long ones first, so that no process is left with one at the end.
        order = sorted(missing.values(), key=lambda piece: (-piece.bars, piece.track not in SLOW))
        self._run(_render, order)

    def load(self, piece: Piece) -> np.ndarray:
        return self._store.load(piece)

    def each(self, function: Callable[[Load, Any], Any], items: Iterable[Any]) -> list[Any]:
        items = list(items)
        return self._run(_call, [function] * len(items), items)

    def trim(self) -> None:
        self._store.trim(self._limit)

    def close(self) -> None:
        if self._pool:
            self._pool.shutdown(wait=False, cancel_futures=True)
            self._pool = None

    def _run(self, function: Callable[..., Any], *arguments: Iterable[Any]) -> list[Any]:
        if self._pool is None:
            # Not forked: the service has threads.
            self._pool = ProcessPoolExecutor(
                self._processes, multiprocessing.get_context("spawn"), _start, (self._root,)
            )
        try:
            return list(self._pool.map(function, *arguments))
        except BrokenProcessPool as error:
            self.close()
            # Most likely the system took its memory. The job can be tried again.
            raise MemoryError("a render process ended") from error


SLOW = ("pad", "choir", "strings", "atmosphere", "horns")
