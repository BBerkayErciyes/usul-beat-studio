"""A generated beat of the rap studio as audio. `usul-beat rhythm` writes seeds to listen to.

Harmony and melody are not generated yet (phase 3): every beat gets the chords and the melodies of the dark
loop of the sound test, moved to its key.
"""

import json
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

from usul_worker.beat.rap import BARS, Beat, generate
from usul_worker.beat.song import Loop, Note
from usul_worker.beat.style import Style
from usul_worker.engine import dsp, layers, mix
from usul_worker.engine.layers import Part
from usul_worker.song_midi import write_midi
from usul_worker.sound_test import DARK, DARK_KIT, MASTER_LUFS, ROUNDS, Rendered, Take, render
from usul_worker.sound_test_checks import check_take, report
from usul_worker.sound_test_loops import LOOPS
from usul_worker.wav import encode_wav

HARMONY = ("pad", "atmosphere", "melody", "counter", "octave", "pluck")
RHYTHM = ("kick", "snare", "hats", "percussion", "808")
F = 5  # The pitch class of the key the harmony was written in.


def harmony(tonic: int) -> dict[str, tuple[Note, ...]]:
    """Moved by the shorter way, at most 6 half steps, so that the registers stay."""
    shift = (tonic - F + 5) % 12 - 5
    written = LOOPS["dark"]().tracks
    return {
        name: tuple(replace(note, pitch=note.pitch + shift) for note in written[name]) for name in HARMONY
    }


def loop_of(beat: Beat, title: str) -> Loop:
    tracks = {**beat.tracks, **harmony(beat.tonic)}
    return Loop(f"{beat.style_id}-{beat.seed}", title, beat.bpm, BARS, tracks)


def take_of(beat: Beat, style: Style) -> Take:
    kit = DARK_KIT | {
        "kick": beat.sounds["kick"],
        "snare": beat.sounds["snare"],
        "closed_hat": beat.sounds["hat"],
    }
    patch = style.bass_patches[beat.sounds["808"]]
    made = {
        "kick": layers.kick(kit),
        "snare": layers.snare(kit),
        "hats": layers.hats(kit),
        "percussion": layers.percussion(kit),
        "808": layers.bass(drive=patch["drive"], top_hz=patch["top_hz"]),
    }
    loop = loop_of(beat, f"{style.name}, seed {beat.seed}")
    parts = {
        name: Part(part.lufs, made.get(name, part.play))
        for name, part in DARK.items()
        # A seed without snaps has no percussion, and silence has no loudness.
        if name == "transitions" or loop.tracks.get(name)
    }
    return Take(lambda: loop, "", f"seed-{beat.seed}", 3.4, parts)


@dataclass(frozen=True)
class Seed:
    beat: Beat
    take: Take
    rendered: Rendered  # Its files: the full beat.
    rhythm: np.ndarray  # Drums and 808 alone, mastered by itself.


def render_seed(style: Style, seed: int) -> Seed:
    beat = generate(style, seed)
    take = take_of(beat, style)
    rendered = render(take)
    alone = mix.total({name: stem for name, stem in rendered.stems.items() if name in RHYTHM})
    return Seed(beat, take, rendered, mix.master(alone, mix.drive_for(alone, MASTER_LUFS)))


def render_seeds(style: Style, seeds: Iterable[int]) -> list[Seed]:
    """Every file at the loudness of the quietest one."""
    result = [render_seed(style, seed) for seed in seeds]
    audio = [each.rendered.files[each.take.name] for each in result] + [each.rhythm for each in result]
    levels = [mix.measured(each) for each in audio]
    for samples, level in zip(audio, levels, strict=True):
        samples *= dsp.db(min(levels) - level)
    return result


def description(beat: Beat) -> Mapping[str, object]:
    return {"seed": beat.seed, "bpm": beat.bpm, "key": beat.key, "sounds": dict(beat.sounds)}


def write_seeds(directory: Path, style: Style, seeds: Iterable[int]) -> str:
    """Writes the files and returns the measurements."""
    directory.mkdir(parents=True, exist_ok=True)
    rendered = render_seeds(style, seeds)
    for each in rendered:
        name = each.take.name
        audio = each.rendered.files[name]
        (directory / f"{name}.wav").write_bytes(encode_wav(np.tile(audio, (ROUNDS, 1))))
        (directory / f"{name}-rhythm.wav").write_bytes(encode_wav(np.tile(each.rhythm, (ROUNDS, 1))))
        (directory / f"{name}.mid").write_bytes(write_midi(each.take.loop()))
    listing = [description(each.beat) for each in rendered]
    (directory / "seeds.json").write_text(
        json.dumps(listing, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    text = report({each.take.name: check_take(each.rendered, each.take) for each in rendered})
    (directory / "measurements.txt").write_text(text, encoding="utf-8", newline="\n")
    return text
