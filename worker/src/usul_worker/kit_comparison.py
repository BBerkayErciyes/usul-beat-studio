"""The same two beats with every synthesized kit at the same loudness, to choose a darbuka sound by ear."""

from pathlib import Path

import numpy as np

from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.model import BeatParameters, Tempo, TempoUnit
from usul_worker.config import REPO_ROOT
from usul_worker.kit import load_kit
from usul_worker.listening_set import DARBUKA, ROMAN
from usul_worker.loudness import loudness
from usul_worker.sampler import PEAK, Sampler
from usul_worker.synth_kit import CLAY_KIT, DEFAULT_KIT, METAL_KIT, ensure_synth_kit
from usul_worker.usul_template import load_usul
from usul_worker.wav import encode_wav

KITS = {"K1": DEFAULT_KIT, "K2": CLAY_KIT, "K3": METAL_KIT}
BEATS = {"9-8": (ROMAN, 110), "4-4": (DARBUKA, 95)}
SEED = 7

README = REPO_ROOT / "docs" / "data" / "kit-comparison-readme.txt"


def write_kit_comparison(directory: Path) -> float:
    """Returns the common loudness in LUFS."""
    audio = {}
    for name, (usul_id, bpm) in BEATS.items():
        usul = load_usul(usul_id)
        parameters = BeatParameters(usul_id, Tempo(bpm, TempoUnit.QUARTER), SEED, 0.5, 0.4, 0.5)
        beat = generate_beat(usul, parameters, GROOVE_MODELS["rule-based"])
        for label, kit in KITS.items():
            audio[f"{label}_{name}"] = Sampler(load_kit(ensure_synth_kit(kit=kit))).render(beat)

    audio, level = _matched(audio)
    directory.mkdir(parents=True, exist_ok=True)
    for name, samples in audio.items():
        (directory / f"{name}.wav").write_bytes(encode_wav(samples))
    text = README.read_text(encoding="utf-8").format(lufs=level)
    (directory / "README.txt").write_text(text, encoding="utf-8-sig", newline="\n")
    return level


def _matched(audio: dict[str, np.ndarray]) -> tuple[dict[str, np.ndarray], float]:
    """All files as loud as the quietest one, so that none has to go above the peak level."""
    levels = {name: loudness(samples) for name, samples in audio.items()}
    target = min(levels.values())
    matched = {name: samples * 10 ** ((target - levels[name]) / 20) for name, samples in audio.items()}
    assert max(np.abs(samples).max() for samples in matched.values()) <= PEAK + 1e-9
    return matched, target
