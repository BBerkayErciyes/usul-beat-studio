"""Writes the blind comparison of the drum layers: trap rules, frequency baseline and model.

Each set has one darbuka part with the three drum layers, at the same loudness, under letters in a shuffled
order. The answer key is a separate file.
"""

import argparse
import sys
from dataclasses import replace
from pathlib import Path
from random import Random

from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.learned import drum_model
from usul_worker.beat.model import Beat, BeatParameters, LearnedDrums, Tempo, TempoUnit
from usul_worker.catalog import catalog, service_drum_model, service_kit
from usul_worker.loudness import loudness
from usul_worker.sampler import Sampler
from usul_worker.usul_template import load_usul
from usul_worker.wav import encode_wav

from usul_ml.config import REPO_ROOT
from usul_ml.evaluate import frequency_model
from usul_ml.groove_data import load

OUTPUT = REPO_ROOT / "output" / "learned-drums"
ANSWER_KEY = "answer-key.txt"
USUL = "darbuka-4-4-maqsum"
# Per set: style, quarter notes per minute and seed. Fixed before anyone listened, none was picked by ear.
SETS = (("rock", 100, 101), ("funk", 95, 102), ("hiphop", 90, 103))
LETTERS = "abc"
# Fixed, so the letters stay when the files are written again.
ORDER_SEED = 4417


def beats(style: str, bpm: int, seed: int, baseline: dict, model_id: str) -> dict[str, Beat]:
    """The same request with each of the three drum layers, keyed by what made it."""
    usul = load_usul(USUL)
    parameters = BeatParameters(USUL, Tempo(bpm, TempoUnit.QUARTER), seed, 0.5, 0.4, 0.5)
    groove = GROOVE_MODELS["rule-based"]
    layers = {
        "trap rules": None,
        "frequency baseline": (LearnedDrums(style, "frequency"), drum_model(baseline)),
        f"model {model_id}": (LearnedDrums(style, model_id), service_drum_model(model_id)),
    }
    preset = catalog().preset_for(usul, catalog().default_kit)
    return {
        name: replace(generate_beat(usul, parameters, groove, learned), preset=preset)
        for name, learned in layers.items()
    }


def write(directory: Path, baseline: dict) -> list[Path]:
    model_id = next(entry.id for entry in catalog().drum_models.values() if entry.offered)
    sampler = Sampler(service_kit(catalog().default_kit))
    order = Random(ORDER_SEED)
    directory.mkdir(parents=True, exist_ok=True)
    key = ["Do not open before all answers are written down.", ""]
    files = []
    for number, (style, bpm, seed) in enumerate(SETS, 1):
        made = list(beats(style, bpm, seed, baseline, model_id).items())
        order.shuffle(made)
        sounds = [sampler.render(beat) for _, beat in made]
        levels = [loudness(sound) for sound in sounds]
        for letter, (name, _), sound, level in zip(LETTERS, made, sounds, levels, strict=True):
            # Turned down to the quietest of the set, so nothing can clip.
            path = directory / f"{number}-{letter}.wav"
            path.write_bytes(encode_wav(sound * 10 ** ((min(levels) - level) / 20)))
            key.append(f"{path.name}: {name} (style {style}, {bpm} BPM, seed {seed})")
            files.append(path)
    (directory / ANSWER_KEY).write_text("\n".join(key) + "\n", encoding="utf-8", newline="\n")
    return files


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=OUTPUT)
    arguments = parser.parse_args(argv)
    baseline, _ = frequency_model(load()[0])
    files = write(arguments.out, baseline)
    print(f"{len(files)} files in {arguments.out.resolve()}, answer key in {ANSWER_KEY}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
