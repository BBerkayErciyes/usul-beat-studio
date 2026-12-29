"""Do seeds differ for an ear? The measure is set against the one time this was listened to.

On 2026-12-29 the seeds 1 to 8 of the first generator were heard as "all alike, like faster versions of each
other", while the measure of that time passed. Those eight beats are kept in data/seeds_heard_alike.json: a
measure that calls them different is wrong again. It stays a proxy, see usul_worker.variety.
"""

import json
from itertools import combinations
from pathlib import Path

import numpy as np
import pytest

from usul_worker.beat.rap import generate
from usul_worker.beat.song import Note
from usul_worker.style_file import load_style
from usul_worker.variety import clearly_different, features

HEARD = Path(__file__).parent / "data" / "seeds_heard_alike.json"


def of(style, beat):
    return features(beat.tracks, beat.sounds, style.bass_patches[beat.sounds["808"]])


def test_the_seeds_that_were_heard_as_alike_are_measured_as_alike():
    beats = []
    for beat in json.loads(HEARD.read_text(encoding="utf-8"))["beats"]:
        tracks = {
            name: [
                Note(tick, length, pitch, 100, lane, bool(slide))
                for tick, length, pitch, lane, slide in notes
            ]
            for name, notes in beat["tracks"].items()
        }
        beats.append(features(tracks, beat["sounds"], beat["patch"]))
    pairs = [clearly_different(a, b) for a, b in combinations(beats, 2)]
    assert np.mean(pairs) < 0.1


@pytest.mark.parametrize("style_id", ["dark-atmos-draft", "hard-weight-draft"])
def test_seeds_are_told_apart(style_id):
    style = load_style(style_id)
    beats = [generate(style, seed) for seed in range(1, 201)]
    heard = [of(style, beat) for beat in beats]
    same, other = [], []
    for (i, first), (j, second) in combinations(enumerate(heard), 2):
        (same if beats[i].groove == beats[j].groove else other).append(clearly_different(first, second))
    assert np.mean(other) >= 0.95
    # Two seeds of one groove are meant to be of one family. They are still not to be copies.
    assert np.mean(same) >= 0.15
    assert np.mean(same + other) >= 0.83
    # The seeds of the rhythm loops, one of each groove: every pair.
    assert all(clearly_different(a, b) for a, b in combinations(heard[: len(style.grooves)], 2))
