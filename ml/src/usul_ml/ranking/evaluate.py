"""How well the order of unseen songs fits the ratings, with an honest answer when that cannot be known."""

from collections.abc import Sequence
from dataclasses import dataclass
from hashlib import sha256

import numpy as np

from usul_ml.ranking.features import Features
from usul_ml.ranking.model import fit

# With 40 of each kind, an order at random scores between 0.37 and 0.63 in 95 of 100 cases. With fewer, no
# result means much.
MIN_OF_EACH = 40
MIN_SEEDS = 60
FOLDS = 5
PULLS = (3.0, 10.0, 30.0, 100.0)
ROUNDS = 1000


@dataclass(frozen=True)
class Amount:
    liked: int
    disliked: int
    seeds: int

    @classmethod
    def of(cls, liked: Sequence[bool], groups: Sequence[str]) -> "Amount":
        return cls(sum(liked), len(liked) - sum(liked), len(set(groups)))

    @property
    def missing(self) -> list[str]:
        """What it takes until there is an answer. Empty when there is enough."""
        wanted = (
            (MIN_OF_EACH - self.liked, "more liked songs"),
            (MIN_OF_EACH - self.disliked, "more disliked songs"),
            (MIN_SEEDS - self.seeds, "more different seeds"),
        )
        return [f"{count} {what}" for count, what in wanted if count > 0]


@dataclass(frozen=True)
class Result:
    """`order`: the share of pairs, one liked and one not, that are in the right order. 0.5 is guessing."""

    order: float
    low: float  # 95 of 100 resamplings are between low and high.
    high: float
    surprise: float  # Mean log loss.
    surprise_of_guessing: float  # The same if every song gets the share of liked songs.

    @property
    def is_better_than_guessing(self) -> bool:
        return self.low > 0.5 and self.surprise < self.surprise_of_guessing


def evaluate(songs: Sequence[Features], liked: Sequence[bool], groups: Sequence[str]) -> Result:
    """Cross-validation. Every song is judged by a model that has not seen it or another song of its seed."""
    truth = np.array(liked, dtype=float)
    fold = folds(liked, groups)
    chance, guess = np.zeros(len(truth)), np.zeros(len(truth))
    for number in range(FOLDS):
        test, train = np.flatnonzero(fold == number), np.flatnonzero(fold != number)
        if len(test) == 0:
            continue
        # The strength is chosen inside of the training part, otherwise the result would be too good.
        pull = best_pull(_pick(songs, train), truth[train], _pick(groups, train))
        chance[test] = fit(_pick(songs, train), truth[train], pull).chance(_pick(songs, test))
        guess[test] = (truth[train].sum() + 0.5) / (len(train) + 1)
    low, high = _spread(chance, truth, fold, groups)
    return Result(
        _order(chance, truth, fold, np.ones(len(truth))),
        low,
        high,
        float(_surprise(chance, truth).mean()),
        float(_surprise(guess, truth).mean()),
    )


def folds(liked: Sequence[bool], groups: Sequence[str]) -> np.ndarray:
    """All songs of a seed are in one fold, and likes are spread. The same data gives the same folds."""
    first = {}
    for group, is_liked in zip(groups, liked, strict=True):
        first[group] = first.get(group, False) or is_liked
    ordered = sorted(first, key=lambda group: (first[group], sha256(group.encode()).hexdigest()))
    number = {group: index % FOLDS for index, group in enumerate(ordered)}
    return np.array([number[group] for group in groups])


def best_pull(songs: Sequence[Features], truth: np.ndarray, groups: Sequence[str]) -> float:
    fold = folds([bool(each) for each in truth], groups)

    def surprise(pull: float) -> float:
        total = 0.0
        for number in range(FOLDS):
            test, train = np.flatnonzero(fold == number), np.flatnonzero(fold != number)
            if len(test) and len(train):
                model = fit(_pick(songs, train), truth[train], pull)
                total += _surprise(model.chance(_pick(songs, test)), truth[test]).sum()
        return total

    # The strongest of equals.
    return min(reversed(PULLS), key=surprise)


def _pick(values: Sequence, indices: np.ndarray) -> list:
    return [values[index] for index in indices]


def _surprise(chance: np.ndarray, truth: np.ndarray) -> np.ndarray:
    return -np.log(np.where(truth == 1, chance, 1 - chance))


def _order(chance: np.ndarray, truth: np.ndarray, fold: np.ndarray, weight: np.ndarray) -> float:
    """Pairs are compared inside of a fold only: two folds have two models, whose numbers do not compare."""
    right = pairs = 0.0
    for number in range(FOLDS):
        good, bad = (np.flatnonzero((fold == number) & (truth == kind)) for kind in (1, 0))
        wins = np.sign(chance[good][:, None] - chance[bad][None, :]) / 2 + 0.5
        right += weight[good] @ wins @ weight[bad]
        pairs += weight[good].sum() * weight[bad].sum()
    return float(right / pairs) if pairs else 0.5


def _spread(
    chance: np.ndarray, truth: np.ndarray, fold: np.ndarray, groups: Sequence[str]
) -> tuple[float, float]:
    """Draws seeds, not songs, because songs of one seed are not independent."""
    names = sorted(set(groups))
    member = np.array([names.index(group) for group in groups])
    random = np.random.default_rng(0)
    results = [
        _order(chance, truth, fold, np.bincount(drawn, minlength=len(names))[member].astype(float))
        for drawn in random.integers(0, len(names), (ROUNDS, len(names)))
    ]
    low, high = np.quantile(results, [0.025, 0.975])
    return float(low), float(high)
