"""Random choices built on Random.random() only.

Python guarantees the sequence of random() for a seed across versions. It does not guarantee this for
choice(), shuffle() or uniform().
"""

from collections.abc import Sequence
from random import Random


def chance(rng: Random, probability: float) -> bool:
    return rng.random() < probability


def pick[T](rng: Random, options: Sequence[T]) -> T:
    return options[int(rng.random() * len(options))]


def spread(rng: Random, limit: float) -> float:
    """A value from -limit to limit. Values near 0 are more likely."""
    return (rng.random() + rng.random() - 1) * limit
