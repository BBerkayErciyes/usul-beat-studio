"""Logistic regression with a strong pull to zero: small enough to read, enough for hundreds of ratings."""

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from usul_ml.ranking.features import Features

RARE = 3  # A name that was seen less often says nothing.
STEPS = 50


@dataclass(frozen=True)
class Encoding:
    """Features as numbers of similar size. Made from the training songs only."""

    numbers: tuple[tuple[str, float, float], ...]  # Name, mean, spread.
    kinds: tuple[tuple[str, str], ...]

    @classmethod
    def of(cls, songs: Sequence[Features]) -> "Encoding":
        numbers = []
        for name in sorted({name for song in songs for name in song.numbers}):
            values = np.array([song.numbers.get(name, 0.0) for song in songs])
            if values.std() > 1e-9:
                numbers.append((name, float(values.mean()), float(values.std())))
        seen = Counter(kind for song in songs for kind in song.kinds.items())
        # A name that all songs have says nothing either.
        kinds = sorted(kind for kind, count in seen.items() if RARE <= count < len(songs))
        return cls(tuple(numbers), tuple(kinds))

    @property
    def names(self) -> list[str]:
        return [name for name, _, _ in self.numbers] + [f"{name}: {value}" for name, value in self.kinds]

    def rows(self, songs: Sequence[Features]) -> np.ndarray:
        rows = [
            [(song.numbers.get(name, 0.0) - mean) / spread for name, mean, spread in self.numbers]
            + [float(song.kinds.get(name) == value) for name, value in self.kinds]
            for song in songs
        ]
        return np.array(rows, dtype=float).reshape(len(songs), len(self.names))


@dataclass(frozen=True)
class Model:
    encoding: Encoding
    weights: np.ndarray
    offset: float

    def chance(self, songs: Sequence[Features]) -> np.ndarray:
        """That the listener likes each song."""
        return _sigmoid(self.encoding.rows(songs) @ self.weights + self.offset)


def fit(songs: Sequence[Features], liked: np.ndarray, pull: float) -> Model:
    """`pull` is the strength of the prior: a larger one trusts the ratings less. No randomness."""
    encoding = Encoding.of(songs)
    rows = np.column_stack([encoding.rows(songs), np.ones(len(songs))])
    # The offset is free, so that a listener who likes most songs is no surprise.
    prior = np.diag([pull] * len(encoding.names) + [1e-6])
    weights = np.zeros(rows.shape[1])
    # Half a like and half a dislike more, so that the offset stays finite when all songs were liked.
    share = (liked.sum() + 0.5) / (len(liked) + 1)
    weights[-1] = np.log(share / (1 - share))
    for _ in range(STEPS):
        chance = _sigmoid(rows @ weights)
        slope = rows.T @ (chance - liked) + prior @ weights
        curve = (rows * (chance * (1 - chance))[:, None]).T @ rows + prior
        # A full Newton step can overshoot, so its size is limited.
        step = np.linalg.solve(curve, slope)
        step *= min(1.0, 5.0 / max(np.abs(step).max(), 1e-12))
        weights -= step
        if np.abs(step).max() < 1e-9:
            break
    return Model(encoding, weights[:-1], float(weights[-1]))


def _sigmoid(values: np.ndarray) -> np.ndarray:
    return 1 / (1 + np.exp(-np.clip(values, -30, 30)))
