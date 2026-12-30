"""The bench of the demo, with other web workers as helpers.

Python in a browser cannot wait for another worker. So a render is given up with Needed when something is
missing, the page lets the helpers make it, and the render starts again and finds it. The code that renders
knows nothing of this, and the results are those of one process.
"""

import pickle
from collections import OrderedDict
from collections.abc import Callable, Iterable
from typing import Any

import numpy as np

from usul_worker.pieces import Load, Piece

# Bytes of pieces that stay for the next song. A loop needs about 60 MB, a song of two minutes about 350.
KEPT = 400_000_000


class Needed(Exception):
    """The helpers have to work first."""


def _render(load: Load, piece: Piece) -> np.ndarray:
    return piece.render()


def _pieces_of(item: Any) -> Iterable[Piece]:
    return (item,) if isinstance(item, Piece) else item.pieces.values()


class Crew:
    """A Bench. Without helpers it makes everything itself."""

    def __init__(self) -> None:
        self.has_helpers = False
        self._pieces: OrderedDict[str, np.ndarray] = OrderedDict()  # The one used last is at the end.
        self._results: dict[
            tuple[int, int], Any
        ] = {}  # By the number of the call to each(), and of the item.
        self._calls = 0
        self._tasks: list[tuple[Any, Callable[[Load, Any], Any], Any]] = []

    def begin(self) -> None:
        """Before every attempt. The same render makes the same calls in the same order."""
        self._calls = 0
        self._tasks = []

    def end(self) -> None:
        """After a render that has succeeded."""
        self._results.clear()

    def prepare(self, pieces: Iterable[Piece]) -> None:
        wanted = {piece.key: piece for piece in pieces}
        self._trim(wanted)
        missing = [(key, _render, piece) for key, piece in wanted.items() if key not in self._pieces]
        if missing and self.has_helpers:
            # Pieces of one length use the same filters and rooms, which each helper keeps for a while only.
            self._ask(sorted(missing, key=lambda task: (-task[2].bars, task[2].hall_seconds, task[2].bpm)))
        for key, _, piece in missing:
            self._pieces[key] = piece.render()
        for key in wanted:
            self._pieces.move_to_end(key)

    def load(self, piece: Piece) -> np.ndarray:
        if piece.key not in self._pieces:
            self._pieces[piece.key] = piece.render()
        return self._pieces[piece.key]

    def each(self, function: Callable[[Load, Any], Any], items: Iterable[Any]) -> list[Any]:
        call, items = self._calls, list(items)
        self._calls += 1
        if self.has_helpers:
            asked = [((call, number), function, item) for number, item in enumerate(items)]
            if missing := [task for task in asked if task[0] not in self._results]:
                self._ask(missing)
        known = self._results
        return [
            known[call, number] if (call, number) in known else function(self.load, item)
            for number, item in enumerate(items)
        ]

    def _ask(self, tasks: list) -> None:
        self._tasks = tasks
        raise Needed

    @property
    def asked(self) -> int:
        return len(self._tasks)

    def task(self, number: int) -> bytes:
        """What a helper needs to know. Made when a helper is free, because it can have many megabytes."""
        _, function, item = self._tasks[number]
        pieces = {} if function is _render else {piece.key: self.load(piece) for piece in _pieces_of(item)}
        return pickle.dumps((function, item, pieces), protocol=5)

    def answer(self, number: int, result: bytes) -> None:
        self._keep(number, pickle.loads(result))

    def do(self, number: int) -> None:
        """A task that no helper has time for."""
        _, function, item = self._tasks[number]
        self._keep(number, function(self.load, item))

    def _keep(self, number: int, result: Any) -> None:
        name, function, _ = self._tasks[number]
        (self._pieces if function is _render else self._results)[name] = result

    def _trim(self, wanted: Iterable[str]) -> None:
        """Gives up the pieces that were not used for the longest time."""
        total = sum(piece.nbytes for piece in self._pieces.values())
        for key in [key for key in self._pieces if key not in wanted]:
            if total <= KEPT:
                break
            total -= self._pieces.pop(key).nbytes


def help_with(task: bytes) -> bytes:
    """The side of a helper."""
    function, item, pieces = pickle.loads(task)
    return pickle.dumps(function(lambda piece: pieces[piece.key], item), protocol=5)
