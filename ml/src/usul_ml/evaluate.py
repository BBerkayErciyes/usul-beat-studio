"""Compares the exported model with the baselines, see docs/design/phase-2-learned-drums.md.

    uv run usul-ml-evaluate ../models/gmd-gru-v1.json                  # validation
    uv run usul-ml-evaluate ../models/gmd-gru-v1.json --split test     # once, after all choices

Everything is computed with the integer code that runs in the product.
"""

import argparse
import itertools
import json
import math
from collections import defaultdict
from pathlib import Path
from random import Random

import numpy as np
from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.learned import (
    OFFSET_EDGES,
    SILENCE,
    STEP_TICKS,
    STEPS,
    STYLES,
    VELOCITY_EDGES,
    VOICES,
    DrumModel,
    Sampling,
    Step,
    bin_of,
    combination_of,
    drum_model,
    weights_of,
)
from usul_worker.beat.model import BeatParameters, Stroke, Tempo, TempoUnit, Track
from usul_worker.usul_template import load_usul

from usul_ml.frequency import ALPHAS, Counts
from usul_ml.groove_data import Performance, load
from usul_ml.sequences import WINDOW

OFFERED = ("rock", "funk", "hiphop")
SAMPLES = 100  # Sequences of 8 bars per style and generator.
VELOCITY_TOLERANCE, OFFSET_TOLERANCE = 4, 5
# A bar with fewer hits, such as one kick on the first step, is in the training data by chance.
MIN_HITS_OF_A_COPY = 4
RESAMPLES = 10_000
USUL = "darbuka-4-4-maqsum"


def likelihood(model: DrumModel, performances: list[Performance]) -> np.ndarray:
    """Per performance: summed negative log likelihood of hits, velocity and offset, and the steps."""
    result = np.zeros((len(performances), 4))
    for row, performance in enumerate(performances):
        for start in range(0, len(performance.steps), WINDOW):
            state, history = model.start(), []
            for step in performance.steps[start : start + WINDOW]:
                state, prediction = model.step(state, history, performance.style_index, performance.bpm)
                combination = combination_of(step)
                result[row, 0] += _surprise(prediction.combinations, combination, model)
                if combination:
                    for voice, (velocities, offsets) in enumerate(prediction.details(combination)):
                        if hit := step[voice]:
                            velocity = bin_of(VELOCITY_EDGES, hit[0])
                            result[row, 1] += _surprise(velocities, velocity, model)
                            result[row, 2] += _surprise(offsets, bin_of(OFFSET_EDGES, hit[1]), model)
                result[row, 3] += 1
                history.append(step)
    return result


def _surprise(logits: list[int], chosen: int, model: DrumModel) -> float:
    weights = weights_of(logits, model.exp_table)
    return -math.log(weights[chosen] / sum(weights))


def per_step(sums: np.ndarray) -> dict[str, float]:
    hits, velocity, offset = sums[:, :3].sum(axis=0) / sums[:, 3].sum()
    return {
        "total": round(hits + velocity + offset, 4),
        "hits": round(hits, 4),
        "velocity": round(velocity, 4),
        "offset": round(offset, 4),
    }


def difference(model: np.ndarray, baseline: np.ndarray) -> dict[str, float]:
    """Model minus baseline per step, negative is better, with a 95% interval over performances."""
    delta = (model[:, :3] - baseline[:, :3]).sum(axis=1)
    steps = model[:, 3]
    picks = np.random.default_rng(1).integers(0, len(delta), (RESAMPLES, len(delta)))
    means = delta[picks].sum(axis=1) / steps[picks].sum(axis=1)
    low, high = np.quantile(means, [0.025, 0.975])
    return {
        "mean": round(float(delta.sum() / steps.sum()), 4),
        "low": round(float(low), 4),
        "high": round(float(high), 4),
    }


def samples_of_model(model: DrumModel, style: int, tempos: list[int]) -> list[list[Step]]:
    """Eight new bars each, without the rules of the product."""
    result = []
    for seed in range(SAMPLES):
        rng = Random(seed)
        sampling = Sampling(model, style, tempos[seed % len(tempos)], rng)
        for _ in range(8):
            sampling.bar()
        result.append(sampling.history)
    return result


def samples_of_rules(tempos: list[int]) -> list[list[Step]]:
    """The trap layer as the studio makes it with its default settings, on the grid of 16 steps."""
    usul = load_usul(USUL)
    voices = {Stroke.CLAP: Stroke.SNARE}
    result = []
    for seed in range(SAMPLES):
        tempo = Tempo(max(60, min(170, tempos[seed % len(tempos)])), TempoUnit.QUARTER)
        parameters = BeatParameters(usul.id, tempo, seed, 0.5, 0.4, 0.5)
        pattern = generate_beat(usul, parameters, GROOVE_MODELS["rule-based"]).pattern
        steps = [list(SILENCE) for _ in range(8 * STEPS)]
        for event in pattern.events:
            if event.track is Track.TRAP:
                voice = VOICES.index(voices.get(event.stroke, event.stroke))
                steps[event.grid_tick // STEP_TICKS][voice] = (event.velocity, event.offset)
        result.append([tuple(step) for step in steps])
    return result


def describe(sequences: list) -> dict:
    """Density, velocity, timing and repetition of sequences of steps."""
    bars = 0
    positions = np.zeros((len(VOICES), STEPS))
    velocities, offsets = defaultdict(list), defaultdict(list)
    similarity = []
    for steps in sequences:
        sets = []
        for at in range(0, len(steps), STEPS):
            bars += 1
            hits = set()
            for step, values in enumerate(steps[at : at + STEPS]):
                for voice, hit in enumerate(values):
                    if hit:
                        positions[voice, step] += 1
                        velocities[voice].append(hit[0])
                        offsets[voice].append(hit[1])
                        hits.add((step, voice))
            sets.append(hits)
        similarity += [len(a & b) / len(a | b) for a, b in itertools.pairwise(sets) if a | b]
    return {
        "bars": bars,
        "hits_per_bar": {
            voice.value: round(float(positions[number].sum() / bars), 2)
            for number, voice in enumerate(VOICES)
        },
        "velocity": _spread(velocities),
        "offset": _spread(offsets),
        "bar_to_bar_similarity": round(float(np.mean(similarity)), 3),
        "positions": (positions / bars).tolist(),
    }


def _spread(values: dict[int, list[int]]) -> dict[str, list[float]]:
    return {
        voice.value: [round(float(np.mean(values[n])), 1), round(float(np.std(values[n])), 1)]
        for n, voice in enumerate(VOICES)
        if values[n]
    }


def position_distance(generated: dict, real: dict) -> float:
    """Mean absolute difference of the chance of a hit, over all voices and steps."""
    return round(float(np.abs(np.array(generated["positions"]) - np.array(real["positions"])).mean()), 4)


class TrainingBars:
    def __init__(self, performances: list[Performance]) -> None:
        self.by_hits: dict[tuple, list] = defaultdict(list)
        self.phrases = set()
        for performance in performances:
            bars = performance.bars
            for bar in bars:
                self.by_hits[_hits(bar)].append(bar)
            self.phrases.update(tuple(map(_hits, bars[at : at + 4])) for at in range(len(bars) - 3))

    def compare(self, sequences: list) -> dict:
        bars = same = copies = phrases = copied_phrases = sparse_copies = 0
        for steps in sequences:
            own = [steps[at : at + STEPS] for at in range(0, len(steps), STEPS)]
            for bar in own:
                if not any(_hits(bar)):
                    continue
                known = self.by_hits.get(_hits(bar), [])
                copy = any(_copy(bar, other) for other in known)
                if sum(hit is not None for step in bar for hit in step) < MIN_HITS_OF_A_COPY:
                    sparse_copies += copy
                    continue
                bars += 1
                same += bool(known)
                copies += copy
            for at in range(0, len(own) - 3, 4):
                phrases += 1
                copied_phrases += tuple(map(_hits, own[at : at + 4])) in self.phrases
        return {
            "bars": bars,
            "same_hits": same,
            "copies": copies,
            "share_copies": round(copies / bars, 4) if bars else 0,
            "copies_of_sparser_bars": sparse_copies,
            "phrases_of_4_bars": phrases,
            "phrases_with_same_hits": copied_phrases,
        }


def _hits(bar) -> tuple[int, ...]:
    return tuple(combination_of(step) for step in bar)


def _copy(bar, other) -> bool:
    return all(
        abs(a[0] - b[0]) <= VELOCITY_TOLERANCE and abs(a[1] - b[1]) <= OFFSET_TOLERANCE
        for one, two in zip(bar, other, strict=True)
        for a, b in zip(one, two, strict=True)
        if a
    )


def frequency_model(performances: list[Performance]) -> tuple[dict, float]:
    """With the smoothing that does best on validation."""
    counts = Counts([p for p in performances if p.split == "train"])
    validation = [p for p in performances if p.split == "validation"]
    scores = {
        alpha: per_step(likelihood(drum_model(counts.model(alpha)), validation))["total"] for alpha in ALPHAS
    }
    alpha = min(scores, key=scores.get)
    return counts.model(alpha), alpha


def evaluate(content: dict, split: str) -> dict:
    performances, lost = load()
    model = drum_model(content)
    baseline_content, alpha = frequency_model(performances)
    baseline = drum_model(baseline_content)
    chosen = [p for p in performances if p.split == split]
    training = [p for p in performances if p.split == "train"]

    of_model, of_baseline = likelihood(model, chosen), likelihood(baseline, chosen)
    result = {
        "split": split,
        "frequency_alpha": alpha,
        "data": {"lost": dict(lost), "performances": len(chosen)},
        "likelihood": {
            "model": per_step(of_model),
            "frequency": per_step(of_baseline),
            "difference": difference(of_model, of_baseline),
        },
        "styles": {},
    }
    known = TrainingBars(training)
    real_copies = known.compare([p.steps for p in chosen])
    generated_all, frequency_all = [], []
    for style in OFFERED:
        number = STYLES.index(style)
        rows = np.array([p.style_index == number for p in chosen])
        real = [p for p in chosen if p.style_index == number]
        tempos = sorted({p.bpm for p in real})
        generated = samples_of_model(model, number, tempos)
        frequency = samples_of_model(baseline, number, tempos)
        rules = samples_of_rules(tempos)
        generated_all += generated
        frequency_all += frequency
        described = {
            "real": describe([p.steps for p in real]),
            "model": describe(generated),
            "frequency": describe(frequency),
            "rules": describe(rules),
        }
        for name in ("model", "frequency", "rules"):
            described[name]["position_distance"] = position_distance(described[name], described["real"])
        for values in described.values():
            del values["positions"]
        result["styles"][style] = {
            "performances": len(real),
            "likelihood": {
                "model": per_step(of_model[rows]),
                "frequency": per_step(of_baseline[rows]),
                "difference": difference(of_model[rows], of_baseline[rows]),
            },
            "distributions": described,
            "copies": {"model": known.compare(generated), "real": known.compare([p.steps for p in real])},
        }
    result["copies"] = {
        "model": known.compare(generated_all),
        "frequency": known.compare(frequency_all),
        "real": real_copies,
    }
    total = result["likelihood"]
    result["criterion"] = {
        "better_in_total_and_hits": total["model"]["total"] < total["frequency"]["total"]
        and total["model"]["hits"] < total["frequency"]["hits"]
        and total["difference"]["high"] < 0,
        "better_per_style": {
            style: values["likelihood"]["difference"]["mean"] < 0
            for style, values in result["styles"].items()
        },
        "not_more_copies_than_real": result["copies"]["model"]["share_copies"]
        <= result["copies"]["real"]["share_copies"],
    }
    return result


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Evaluate an exported drum model.")
    parser.add_argument("model", type=Path)
    parser.add_argument("--split", choices=("validation", "test"), default="validation")
    parser.add_argument("--out", type=Path)
    arguments = parser.parse_args(argv)
    content = json.loads(arguments.model.read_text(encoding="utf-8"))
    result = evaluate(content, arguments.split)
    text = json.dumps(result, indent=1) + "\n"
    if arguments.out:
        arguments.out.parent.mkdir(parents=True, exist_ok=True)
        arguments.out.write_text(text, encoding="utf-8", newline="\n")
    print(text)
