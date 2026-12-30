"""Commands for the ranking model.

    usul-ml-rank check ratings.json
    usul-ml-rank train ratings.json --out runs/ranking/first.json
    usul-ml-rank order runs/ranking/first.json --style drill-draft --length loop --seeds 1-50

Exit codes: 0 there is an answer, 1 a file cannot be used, 3 there is not enough real data for an answer.
"""

import argparse
import json
import sys
from dataclasses import asdict
from pathlib import Path

import numpy as np
from usul_worker.beat.choice import song_with
from usul_worker.song_job import KEYS, SONG_VERSION
from usul_worker.style_file import OFFERED, load_style

from usul_ml.ranking.evaluate import Amount, Result, best_pull, evaluate
from usul_ml.ranking.features import features_of
from usul_ml.ranking.model import Encoding, Model, fit
from usul_ml.ranking.ratings import Ratings, RatingsError, Recipe, read_ratings

FORMAT = 1
NOT_ENOUGH = 3


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="usul-ml-rank", description="Orders songs by what one listener liked."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    check = commands.add_parser("check", help="say whether there is enough data, and what a model is worth")
    check.add_argument("ratings", type=Path)
    train = commands.add_parser("train", help="the same, and write the model if it is better than guessing")
    train.add_argument("ratings", type=Path)
    train.add_argument("--out", type=Path, required=True)
    order = commands.add_parser("order", help="print seeds, the most promising first. Nothing is made")
    order.add_argument("model", type=Path)
    order.add_argument("--style", choices=OFFERED, required=True)
    order.add_argument("--length", choices=("loop", "2min", "3min", "4min"), default="loop")
    order.add_argument("--seeds", type=_seeds, default=range(1, 51), help="for example 1-50")
    arguments = parser.parse_args(argv)
    try:
        if arguments.command == "order":
            return _print_order(arguments.model, arguments.style, arguments.length, arguments.seeds)
        ratings = read_ratings(arguments.ratings.read_bytes())
        return learn(ratings, arguments.out if arguments.command == "train" else None)
    except (OSError, RatingsError) as error:
        print(f"Cannot use the file: {error}", file=sys.stderr)
        return 1


def learn(ratings: Ratings, out: Path | None) -> int:
    liked = [each.liked for each in ratings.usable]
    groups = [each.recipe.group for each in ratings.usable]
    amount = Amount.of(liked, groups)
    print(
        f"{len(liked)} ratings: {amount.liked} liked, {amount.disliked} not, {amount.seeds} different seeds"
    )
    for reason, count in ratings.left_out.items():
        print(f"{count} left out: {reason}")
    if amount.missing:
        print(f"NOT ENOUGH REAL DATA. Still needed: {', '.join(amount.missing)}.")
        print("Nothing was trained, and nothing can be said about how well a model would do.")
        return NOT_ENOUGH

    songs = [features_of(each.recipe) for each in ratings.usable]
    result = evaluate(songs, liked, groups)
    likely = f"{result.low:.0%} to {result.high:.0%}"
    print(f"Pairs in the right order: {result.order:.0%}, likely {likely}. Guessing: 50%")
    print(f"Log loss: {result.surprise:.3f}. Without a model: {result.surprise_of_guessing:.3f}")
    if not result.is_better_than_guessing:
        print("NOT BETTER THAN GUESSING. No model is written.")
        return NOT_ENOUGH
    print("Better than guessing, for this listener and this version. This is a taste and not a quality.")
    if out is not None:
        truth = np.array(liked, dtype=float)
        model = fit(songs, truth, best_pull(songs, truth, groups))
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(
            json.dumps(_written(model, result, amount, ratings.sha256), indent=2) + "\n", encoding="utf-8"
        )
        print(f"Written to {out}. What counts most:")
        strongest = np.argsort(-np.abs(model.weights), kind="stable")[:10]
        for index in strongest:
            print(f"  {model.weights[index]:+.2f} {model.encoding.names[index]}")
    return 0


def _written(model: Model, result: Result, amount: Amount, sha256: str) -> dict:
    return {
        "formatVersion": FORMAT,
        "songVersion": SONG_VERSION,
        "ratings": {**asdict(amount), "sha256": sha256},
        "evaluation": asdict(result),
        "numbers": model.encoding.numbers,
        "kinds": model.encoding.kinds,
        "weights": [float(weight) for weight in model.weights],
        "offset": model.offset,
    }


def read_model(content: str) -> Model:
    try:
        data = json.loads(content)
        version = data["songVersion"]
        if data["formatVersion"] != FORMAT or version != SONG_VERSION:
            raise RatingsError(f"the model is for songs of {version}, these are {SONG_VERSION}. Train again")
        numbers = tuple((name, mean, spread) for name, mean, spread in data["numbers"])
        encoding = Encoding(numbers, tuple((name, value) for name, value in data["kinds"]))
        return Model(encoding, np.array(data["weights"], dtype=float), data["offset"])
    except (KeyError, TypeError, json.JSONDecodeError) as error:
        raise RatingsError(f"not a ranking model: {error!r}") from error


def _print_order(path: Path, style_id: str, length: str, seeds: range) -> int:
    model = read_model(path.read_text(encoding="utf-8"))
    style = load_style(style_id)
    recipes = []
    for seed in seeds:
        beat = song_with(style, seed, length, {}).beat  # The seed chooses tempo and key.
        recipes.append(Recipe(style_id, beat.bpm, KEYS[beat.tonic], length, seed))
    chances = model.chance([features_of(recipe) for recipe in recipes])
    for index in np.argsort(-chances, kind="stable"):
        recipe = recipes[index]
        print(f"seed {recipe.seed:>5}  {recipe.bpm} BPM {recipe.key:<2}  {chances[index]:.0%}")
    return 0


def _seeds(text: str) -> range:
    first, _, last = text.partition("-")
    try:
        seeds = range(int(first), int(last or first) + 1)
    except ValueError:
        raise argparse.ArgumentTypeError("write 1-50") from None
    if not 0 < len(seeds) <= 1000 or seeds[0] < 0:
        raise argparse.ArgumentTypeError("1 to 1000 seeds, the smaller number first")
    return seeds
