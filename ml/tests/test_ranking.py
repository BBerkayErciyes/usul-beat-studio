"""The ranking pipeline with made-up listeners. They show that the code finds a taste that is there, and none
that is not. They say nothing about real ratings, and no result of them is written down anywhere.
"""

import json
from functools import cache
from pathlib import Path
from random import Random

import numpy as np
import pytest
from usul_worker.song_job import KEYS, SONG_VERSION
from usul_worker.style_file import load_style as read_style

from usul_ml.ranking import main as ranking
from usul_ml.ranking.evaluate import FOLDS, Amount, _order, evaluate, folds
from usul_ml.ranking.features import Features, features_of
from usul_ml.ranking.model import Encoding, fit
from usul_ml.ranking.ratings import RatingsError, Recipe, read_ratings

ROOT = Path(__file__).parents[2]
STYLES = ("dark-atmos-draft", "drill-draft", "boom-bap-draft")


load_style = cache(read_style)  # Reading the YAML takes longer than writing a song.


def rating(seed: int, liked: bool, **changes) -> dict:
    style = load_style(changes.get("styleId", STYLES[seed % len(STYLES)]))
    return {
        "jobId": f"00000000-0000-4000-8000-{seed:012}",
        "liked": liked,
        "ratedAt": "2026-12-30T10:00:00Z",
        "styleId": style.id,
        "bpm": sum(style.tempo) // 2,
        "key": KEYS[seed % 12],
        "length": "loop",
        "seed": seed,
        "modelVersion": SONG_VERSION,
        "layers": {},
    } | changes


def export(ratings: list[dict]) -> bytes:
    data = {"formatVersion": 1, "exportedAt": "2026-12-30T10:00:00Z", "ratings": ratings}
    return json.dumps(data).encode()


@cache
def songs(count: int) -> list[Features]:
    return [
        features_of(each.recipe)
        for each in read_ratings(export([rating(n, True) for n in range(count)])).usable
    ]


def groups(count: int) -> list[str]:
    return [str(number) for number in range(count)]


def lover_of(name: str, all_songs: list[Features], noise: float, seed: int = 1) -> list[bool]:
    """Likes the songs with much of one thing, and decides by mood in some cases."""
    random = Random(seed)
    middle = np.median([song.numbers[name] for song in all_songs])
    return [
        random.random() < 0.5 if random.random() < noise else bool(song.numbers[name] > middle)
        for song in all_songs
    ]


def test_a_taste_that_is_there_is_found():
    all_songs = songs(150)
    liked = lover_of("closed_hat per bar", all_songs, noise=0.2)
    result = evaluate(all_songs, liked, groups(150))
    assert result.is_better_than_guessing
    assert result.low < result.order < result.high
    assert evaluate(all_songs, liked, groups(150)) == result


def test_a_taste_that_is_not_there_is_not_found():
    all_songs = songs(100)
    found = 0
    for seed in range(12):
        random = Random(seed)
        found += evaluate(
            all_songs, [random.random() < 0.5 for _ in all_songs], groups(100)
        ).is_better_than_guessing
    # 0.3 of 12 are expected by chance alone.
    assert found <= 2


def test_songs_of_one_seed_are_never_split():
    """Otherwise a copy of a song would be asked for in the test, and the result would be memory."""
    of = [str(number // 3) for number in range(90)]
    liked = [number % 2 == 0 for number in range(90)]
    fold = folds(liked, of)
    assert all(len(set(fold[start : start + 3])) == 1 for start in range(0, 90, 3))
    for number in range(FOLDS):
        assert {liked[index] for index in np.flatnonzero(fold == number)} == {True, False}

    # Three copies of each song with a random answer: whoever splits them finds a perfect taste.
    copies = [song for song in songs(60) for _ in range(3)]
    random = Random(5)
    answers = [answer for answer in [random.random() < 0.5 for _ in range(60)] for _ in range(3)]
    copied = [str(number // 3) for number in range(180)]
    assert not evaluate(copies, answers, copied).is_better_than_guessing


def test_the_order_is_the_share_of_right_pairs():
    truth, fold = np.array([1.0, 0, 1, 0]), np.array([0, 0, 1, 1])
    even = np.ones(4)
    assert _order(np.array([0.9, 0.1, 0.2, 0.1]), truth, fold, even) == 1
    assert _order(np.array([0.1, 0.9, 0.2, 0.1]), truth, fold, even) == 0.5
    assert _order(np.array([0.5, 0.5, 0.5, 0.5]), truth, fold, even) == 0.5


def test_a_listener_who_likes_everything_has_no_taste_to_find():
    model = fit(songs(30), np.ones(30), 10)
    assert np.allclose(model.weights, 0, atol=0.05)
    assert 0.9 < model.chance(songs(30)).min() < 1


def test_names_that_are_new_or_rare_do_not_count():
    known = [Features({"bpm": bpm}, {"groove": "a" if bpm % 2 else "b"}) for bpm in range(10)]
    encoding = Encoding.of([*known, Features({"bpm": 3}, {"groove": "rare"})])
    assert encoding.names == ["bpm", "groove: a", "groove: b"]
    assert encoding.rows([Features({"bpm": 4}, {"groove": "new"})])[0, 1:].tolist() == [0, 0]


def test_a_recipe_gives_the_features_of_its_song():
    plain = features_of(Recipe("boom-bap-draft", 90, "F", "2min", 3))
    assert plain == features_of(Recipe("boom-bap-draft", 90, "F", "2min", 3))
    assert plain.kinds["style"] == "boom-bap-draft" and plain.numbers["swing"] > 0
    assert all(np.isfinite(value) for value in plain.numbers.values())
    without = features_of(Recipe("boom-bap-draft", 90, "F", "2min", 3, {"808": "off"}))
    assert without.numbers["808 per bar"] == 0 < plain.numbers["808 per bar"]
    assert without.numbers["kick per bar"] == plain.numbers["kick per bar"]


def test_too_few_ratings_get_no_answer(tmp_path, capsys):
    """This is what a real export of today says."""
    for count in (0, 1, 30):
        file = tmp_path / "ratings.json"
        file.write_bytes(export([rating(number, number % 2 == 0) for number in range(count)]))
        out = tmp_path / "model.json"
        assert ranking.main(["train", str(file), "--out", str(out)]) == ranking.NOT_ENOUGH
        said = capsys.readouterr().out
        assert "NOT ENOUGH REAL DATA" in said and "%" not in said
        assert not out.exists()
    assert Amount(39, 40, 60).missing == ["1 more liked songs"]
    assert Amount(40, 40, 60).missing == []


def test_ratings_that_cannot_be_used_are_named():
    ratings = read_ratings(
        export(
            [rating(1, True), rating(2, True, modelVersion="song-v1"), rating(3, False) | {"styleId": "gone"}]
        )
    )
    assert len(ratings.usable) == 1
    assert ratings.left_out == {f"made by song-v1, not {SONG_VERSION}": 1, "unknown style gone": 1}


@pytest.mark.parametrize(
    "content",
    [
        b"",
        b"[]",
        b"{}",
        b'{"formatVersion": 2, "ratings": []}',
        export([{"liked": True}]),
        export([rating(1, 1)]),
    ],
)
def test_another_file_is_refused(content, tmp_path, capsys):
    with pytest.raises(RatingsError):
        read_ratings(content)
    file = tmp_path / "ratings.json"
    file.write_bytes(content)
    assert ranking.main(["check", str(file)]) == 1
    assert "Cannot use the file" in capsys.readouterr().err


def test_the_order_of_the_clicks_does_not_matter():
    ratings = [rating(number, number % 3 == 0) for number in range(20)]
    assert read_ratings(export(ratings)).usable == read_ratings(export(ratings[::-1])).usable


def test_from_the_export_to_an_order_of_seeds(tmp_path, capsys):
    count = 120
    recipes = read_ratings(export([rating(number, True) for number in range(count)])).usable
    seeds = [each.recipe.seed for each in recipes]
    liked = dict(zip(seeds, lover_of("closed_hat per bar", songs(count), noise=0.1), strict=True))
    file, out = tmp_path / "ratings.json", tmp_path / "runs" / "model.json"
    file.write_bytes(export([rating(number, liked[number]) for number in range(count)]))
    assert ranking.main(["train", str(file), "--out", str(out)]) == 0
    assert "Better than guessing, for this listener" in capsys.readouterr().out

    asked = ["order", str(out), "--style", "drill-draft", "--seeds", "200-229"]
    assert ranking.main(asked) == 0
    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == 30
    order = [int(line.split()[1]) for line in lines]
    assert sorted(order) == list(range(200, 230))

    data = json.loads(out.read_text())
    out.write_text(json.dumps(data | {"songVersion": "song-v1"}))
    assert ranking.main(asked) == 1
    assert "Train again" in capsys.readouterr().err


def test_nothing_that_makes_songs_knows_the_ranking():
    """It orders seeds for a person. The generator, the backend and the page work without it."""
    for folder, pattern in (("worker/src", "*.py"), ("backend/src/main", "*.java"), ("web/src", "*.ts*")):
        for path in (ROOT / folder).rglob(pattern):
            assert "usul_ml" not in path.read_text(encoding="utf-8"), path
