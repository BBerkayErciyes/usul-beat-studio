"""Reads ratings.json, the export of the studio, and says which ratings can be learned from."""

import hashlib
import json
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from usul_worker.beat.arrange import LENGTHS
from usul_worker.song_job import KEYS, SONG_VERSION
from usul_worker.style_file import OFFERED

FORMAT = 1


class RatingsError(ValueError):
    """The file is not an export of ratings."""


@dataclass(frozen=True)
class Recipe:
    style_id: str
    bpm: int
    key: str
    length: str
    seed: int
    layers: Mapping[str, str] = field(default_factory=dict)  # Only what was chosen.

    @property
    def group(self) -> str:
        """Songs of one seed share their notes, so they are never split between training and test."""
        return f"{self.style_id}:{self.seed}"


@dataclass(frozen=True)
class Rated:
    recipe: Recipe
    liked: bool


@dataclass(frozen=True)
class Ratings:
    usable: tuple[Rated, ...]
    left_out: Mapping[str, int]  # By reason.
    sha256: str


def read_ratings(content: bytes) -> Ratings:
    try:
        data = json.loads(content)
        if data["formatVersion"] != FORMAT:
            raise RatingsError(f"format {data['formatVersion']} is unknown, this code reads {FORMAT}")
        entries = [_rated(each) for each in data["ratings"]]
    except RatingsError:
        raise
    except (KeyError, TypeError, ValueError) as error:
        raise RatingsError(f"not an export of ratings: {error!r}") from error

    left_out: Counter[str] = Counter()
    usable = []
    for version, rated in entries:
        # The same recipe is another song in another version, and its notes cannot be made again.
        if version != SONG_VERSION:
            left_out[f"made by {version}, not {SONG_VERSION}"] += 1
        elif rated.recipe.style_id not in OFFERED:
            left_out[f"unknown style {rated.recipe.style_id}"] += 1
        else:
            usable.append(rated)
    # The order of the export is the order of the clicks, which must not decide anything.
    usable.sort(key=lambda each: repr((each.recipe.group, sorted(each.recipe.layers.items()), each)))
    return Ratings(tuple(usable), dict(left_out), hashlib.sha256(content).hexdigest())


def _rated(entry: Mapping[str, Any]) -> tuple[str, Rated]:
    if not isinstance(entry["liked"], bool):
        raise RatingsError("liked is true or false")
    if entry["key"] not in KEYS or entry["length"] not in LENGTHS:
        raise RatingsError(f"unknown key or length: {entry['key']}, {entry['length']}")
    recipe = Recipe(
        entry["styleId"],
        int(entry["bpm"]),
        entry["key"],
        entry["length"],
        int(entry["seed"]),
        dict(entry.get("layers") or {}),
    )
    return entry["modelVersion"], Rated(recipe, entry["liked"])
