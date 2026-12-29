"""How different two beats are for an ear, as far as numbers can say.

The first measure of this counted key, tempo and any change of a hat step, and passed on seeds that were heard
as the same beat at other speeds. This one ignores key and tempo and looks at five things on their own: where
the kick is, how the 808 moves, how the hats run, where snare and percussion are, and whether the sounds
themselves are far apart. It is a proxy, set against one listening session. Only listening can confirm it.
"""

from collections.abc import Mapping, Sequence
from functools import cache
from itertools import pairwise

import numpy as np

from usul_worker.beat.song import BAR, STEP, Note
from usul_worker.engine import instruments, synth
from usul_worker.engine.dsp import SR

ASPECTS = ("kick", "808", "hats", "snare", "sounds")
CLEARLY = 3  # Of the five.
BARS = 8
# Sounds further apart than this are taken to be told apart. The pools of round 2, heard as alike, lie mostly
# below. An 808 is one tone with harmonics, so its sounds lie closer together.
FAR_DRUM, FAR_808 = 1.5, 0.8
EDGES = np.geomspace(30, 16000, 11)


def _folded(notes: Sequence[Note]) -> dict[tuple[int, str], float]:
    """Where in a two bar figure a lane plays, and in how many of the repeats."""
    result: dict[tuple[int, str], float] = {}
    for note in notes:
        place = (round(note.tick % (2 * BAR) / STEP), note.lane)
        result[place] = min(result.get(place, 0) + 2 / BARS, 1.0)
    return result


def _apart(first: Mapping, second: Mapping) -> float:
    """Weighted Jaccard distance."""
    keys = first.keys() | second.keys()
    most = sum(max(first.get(key, 0), second.get(key, 0)) for key in keys)
    least = sum(min(first.get(key, 0), second.get(key, 0)) for key in keys)
    return 1 - least / most if most else 0.0


def bass_feel(notes: Sequence[Note]) -> tuple[float, float, int]:
    """Notes per bar, the share of the time that sounds, and slides."""
    attacks = sum(not note.slide for note in notes)
    return (
        attacks / BARS,
        sum(note.length for note in notes) / (BARS * BAR),
        sum(note.slide for note in notes),
    )


def hat_feel(notes: Sequence[Note]) -> tuple[bool, float, dict]:
    """Triplets or not, hits of the plain line per bar, and where they are. Rolls are left out."""
    plain = [note for note in notes if note.lane == "closed_hat" and note.length >= STEP]
    places = {(round(note.tick % BAR / 10), ""): 1.0 for note in plain}
    return any(note.tick % STEP for note in plain), len(plain) / BARS, places


def _ratio(first: float, second: float) -> float:
    return max(first, second) / max(min(first, second), 0.25)


@cache
def _print(mono: bytes) -> tuple[np.ndarray, float]:
    samples = np.frombuffer(mono)
    power = np.abs(np.fft.rfft(samples, 1 << 17)) ** 2
    frequency = np.fft.rfftfreq(1 << 17, 1 / SR)
    bands = np.array([power[(frequency >= low) & (frequency < high)].sum() for low, high in pairwise(EDGES)])
    decibels = 10 * np.log10(bands / bands.sum() + 1e-4)
    loud = np.abs(samples) > 0.1 * np.abs(samples).max()
    return decibels, np.flatnonzero(loud)[-1] / SR


def sound_distance(first: np.ndarray, second: np.ndarray) -> float:
    """Colour (how the energy spreads over ten bands) and length. Loudness does not count.

    1 is about 6 dB per band on average, or one sound ringing twice as long as the other.
    """
    colour_a, length_a = _print(np.ascontiguousarray(first, float).tobytes())
    colour_b, length_b = _print(np.ascontiguousarray(second, float).tobytes())
    colour = float(np.sqrt(np.mean((colour_a - colour_b) ** 2))) / 6
    return float(np.hypot(colour, np.log2(max(length_a, 0.005) / max(length_b, 0.005))))


@cache
def drum(name: str) -> np.ndarray:
    return instruments.drum(name)[:, 0]


@cache
def bass_note(patch: tuple[tuple[str, float], ...]) -> np.ndarray:
    """One held E with a patch."""
    values = dict(patch)
    if "glide" in values:
        values["glide_seconds"] = values.pop("glide")
    note = Note(0, 2 * BAR, 28, 120)
    voice = values.pop("voice", "808")
    if voice != "808":
        return instruments.bass(voice, [note], 2 * SR, 1 / (2 * BAR), **values)
    return synth.bass([note], 2 * SR, 1 / (2 * BAR), **values)


def features(
    tracks: Mapping[str, Sequence[Note]], sounds: Mapping[str, str], patch: Mapping[str, float]
) -> dict:
    return {
        "kick": _folded(tracks["kick"]),
        "808": bass_feel(tracks["808"]),
        "hats": hat_feel(tracks["hats"]),
        "snare": _folded([*tracks["snare"], *tracks.get("percussion", ())]),
        "sounds": (
            drum(sounds["kick"]),
            drum(sounds["snare"]),
            drum(sounds["hat"]),
            bass_note(tuple(sorted(patch.items()))),
        ),
    }


def differences(first: dict, second: dict) -> dict[str, bool]:
    (rate_a, held_a, slides_a), (rate_b, held_b, slides_b) = first["808"], second["808"]
    (triplet_a, count_a, places_a), (triplet_b, count_b, places_b) = first["hats"], second["hats"]
    return {
        "kick": _apart(first["kick"], second["kick"]) > 0.5,
        "808": _ratio(rate_a, rate_b) >= 1.6 or abs(held_a - held_b) >= 0.25 or abs(slides_a - slides_b) >= 4,
        "hats": triplet_a != triplet_b or _ratio(count_a, count_b) >= 1.5 or _apart(places_a, places_b) > 0.6,
        "snare": _apart(first["snare"], second["snare"]) > 0.4,
        "sounds": sum(
            sound_distance(a, b) > far
            for a, b, far in zip(
                first["sounds"], second["sounds"], (FAR_DRUM, FAR_DRUM, FAR_DRUM, FAR_808), strict=True
            )
        )
        >= 2,
    }


def clearly_different(first: dict, second: dict) -> bool:
    return sum(differences(first, second).values()) >= CLEARLY
