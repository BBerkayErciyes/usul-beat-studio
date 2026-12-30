"""What is known about a song before it is heard: its choices and counts of its notes. Nothing is rendered."""

from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from usul_worker.beat.arrange import Part, Song
from usul_worker.beat.choice import FINISH, song_with
from usul_worker.beat.song import Note
from usul_worker.beat.style import Style
from usul_worker.song_job import KEYS
from usul_worker.style_file import load_style

from usul_ml.ranking.ratings import Recipe

STEP = 120  # Ticks of a 16th.
LANES = ("kick", "snare", "clap", "closed_hat", "open_hat")


@dataclass(frozen=True)
class Features:
    numbers: Mapping[str, float]
    kinds: Mapping[str, str]  # One of several names, such as the groove.


@lru_cache
def _style(style_id: str) -> Style:
    return load_style(style_id)


def features_of(recipe: Recipe) -> Features:
    """Writes the notes of the song again, which takes some milliseconds."""
    style = _style(recipe.style_id)
    tonic = KEYS.index(recipe.key)
    song = song_with(style, recipe.seed, recipe.length, recipe.layers, bpm=recipe.bpm, tonic=tonic)
    hook = next(part for part in song.parts if part.name == "hook")
    kinds = {
        "style": recipe.style_id,
        "length": recipe.length,
        "groove": song.beat.groove,
        "mode": song.beat.mode,
        "mix": recipe.layers.get(FINISH, "plain"),
        **{f"sound of {layer}": sound for layer, sound in song.beat.sounds.items()},
    }
    numbers = {"bpm": float(recipe.bpm), "swing": float(style.grooves[song.beat.groove].swing)}
    return Features(numbers | _hook(hook) | _form(song), kinds)


def _hook(part: Part) -> dict[str, float]:
    bars = part.section.bars
    drums = [note for track in ("kick", "snare", "hats", "percussion") for note in part.tracks.get(track, ())]
    by_lane = {lane: [note for note in drums if note.lane == lane] for lane in LANES}
    bass = part.tracks.get("808", ())
    hats = by_lane["closed_hat"]
    return {
        **{f"{lane} per bar": len(notes) / bars for lane, notes in by_lane.items()},
        "percussion per bar": len(part.tracks.get("percussion", ())) / bars,
        "808 per bar": len(bass) / bars,
        "melody per bar": sum(len(part.tracks.get(track, ())) for track in ("lead", "keys", "second")) / bars,
        "kicks off the beat": _share(by_lane["kick"], lambda note: note.tick % 480 >= STEP / 2),
        "hats in rolls": _rolled(hats),
        "change of hat velocity": float(np.std([note.velocity for note in hats])) if hats else 0.0,
        "808 slides": _share(bass, lambda note: note.slide),
        "808 length": float(np.mean([note.length for note in bass])) / STEP if bass else 0.0,
        "808 pitch": float(np.mean([note.pitch for note in bass])) if bass else 0.0,
        "tracks": float(len(part.tracks)),
    }


def _form(song: Song) -> dict[str, float]:
    bars = sum(part.section.bars for part in song.parts)
    with_kick = sum(part.section.bars for part in song.parts if "kick" in part.tracks)
    return {
        "parts": float(len(song.parts)),
        "beat switch": float(any(part.section.other_groove for part in song.parts)),
        "bars with a kick": with_kick / bars,
    }


def _share(notes, fits) -> float:
    return sum(map(bool, map(fits, notes))) / len(notes) if notes else 0.0


def _rolled(hats: list[Note]) -> float:
    ticks = sorted(note.tick for note in hats)
    gaps = np.diff(ticks)
    # Swing moves a 16th by some ticks, a roll is much closer.
    return float(np.mean(gaps < 0.8 * STEP)) if len(gaps) else 0.0
