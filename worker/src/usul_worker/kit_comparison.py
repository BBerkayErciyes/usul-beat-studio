"""The same beats with every kit and every mix preset at the same loudness, to choose by ear."""

from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.model import Beat, BeatParameters, Stroke, Tempo, TempoUnit
from usul_worker.catalog import catalog, service_kit
from usul_worker.config import REPO_ROOT
from usul_worker.listening_set import DARBUKA, ROMAN
from usul_worker.loudness import loudness
from usul_worker.measure import dum_over_kick, file_numbers, stroke_levels
from usul_worker.sampler import PEAK, Sampler
from usul_worker.usul_template import load_usul
from usul_worker.wav import encode_wav

D1, D2, K3 = "darbuka-dry", "darbuka-deep", "synth-metal"
SEEDS = (7, 21)
README = REPO_ROOT / "docs" / "data" / "kit-comparison-readme.txt"


@dataclass(frozen=True)
class Entry:
    name: str
    beat: Beat
    kit: str


def entries() -> list[Entry]:
    presets = catalog().presets
    v1, v2, v3 = (presets[f"trap-v{number}-1"] for number in (1, 2, 3))
    roman = _beat(ROMAN, 110, SEEDS[0])
    trap = {seed: _beat(DARBUKA, 95, seed) for seed in SEEDS}
    result = [Entry(f"a_9-8_{label}", roman, kit) for label, kit in (("D1", D1), ("D2", D2), ("K3", K3))]
    for number, seed in enumerate(SEEDS, 1):
        for label, preset in (("0-without", None), ("V1", v1), ("V2", v2), ("V3", v3)):
            result.append(Entry(f"b_beat{number}_D2_{label}", replace(trap[seed], preset=preset), D2))
    first = trap[SEEDS[0]]
    return [
        *result,
        Entry("c_beat1_D1_0-without", first, D1),
        Entry("c_beat1_D1_V3", replace(first, preset=v3), D1),
        Entry("c_beat1_K3", first, K3),
    ]


def write_kit_comparison(directory: Path, chosen: list[Entry] | None = None) -> float:
    """Returns the common loudness in LUFS."""
    audio, table = {}, []
    for entry in chosen or entries():
        sampler = Sampler(service_kit(entry.kit))
        audio[entry.name] = sampler.render(entry.beat)
        table.append(_row(entry, sampler))

    audio, level = _matched(audio)
    directory.mkdir(parents=True, exist_ok=True)
    for name, samples in audio.items():
        (directory / f"{name}.wav").write_bytes(encode_wav(samples))
    text = README.read_text(encoding="utf-8").format(lufs=level, table="\n".join(table))
    (directory / "README.txt").write_text(text, encoding="utf-8-sig", newline="\n")
    return level


def _beat(usul_id: str, bpm: int, seed: int) -> Beat:
    parameters = BeatParameters(usul_id, Tempo(bpm, TempoUnit.QUARTER), seed, 0.5, 0.4, 0.5)
    return generate_beat(load_usul(usul_id), parameters, GROOVE_MODELS["rule-based"])


def _row(entry: Entry, sampler: Sampler) -> str:
    """The loudness is the one before the files are matched."""
    numbers, levels = file_numbers(sampler, entry.beat), stroke_levels(sampler, entry.beat)
    dum = levels[Stroke.DUM]
    cells = [f"{numbers['loudness']:7.1f}", f"{dum - levels[Stroke.TEK]:+8.1f}"]
    if Stroke.KICK in levels:
        cells += [f"{dum - levels[Stroke.KICK]:+9.1f}", f"{dum_over_kick(sampler, entry.beat):+12.1f}"]
    else:
        cells += [f"{'-':>9}", f"{'-':>12}"]
    cells += [f"{numbers['onset_ms']:9.2f}", f"{numbers['loop_step']:8.2f}"]
    return f"{entry.name:22}" + "".join(cells)


def _matched(audio: dict[str, np.ndarray]) -> tuple[dict[str, np.ndarray], float]:
    """All files as loud as the quietest one, so that none has to go above the peak level."""
    levels = {name: loudness(samples) for name, samples in audio.items()}
    target = min(levels.values())
    matched = {name: samples * 10 ** ((target - levels[name]) / 20) for name, samples in audio.items()}
    assert max(np.abs(samples).max() for samples in matched.values()) <= PEAK + 1e-9
    return matched, target
