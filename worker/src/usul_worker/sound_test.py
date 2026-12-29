"""Round 2 of the sound test of the rap studio: a dark loop with variants and three hard directions.

`usul-beat sound-test` writes them. The numbers are start values, see docs/design/rap-beat-maker.md.
"""

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from usul_worker.beat.song import Loop
from usul_worker.engine import dsp, layers, mix
from usul_worker.engine.layers import Part, Studio
from usul_worker.song_midi import write_midi
from usul_worker.sound_test_loops import LOOPS
from usul_worker.wav import encode_wav

MASTER_LUFS = -10.0
HEADROOM_DB = -4.0  # Peak of the sum of the stems.
ROUNDS = 2  # A listening file plays the loop twice, so the loop point is heard.

# The computed drums of the dark style, chosen in round 1.
DARK_KIT = {
    "kick": "kick-round",
    "snare": "snare-dry",
    "clap": "clap-1",
    "closed_hat": "hat-short",
    "open_hat": "hat-open-modular",
    "snap": "snap",
}
HARD_KIT = {"kick": "kick-slam", "snare": "snare-slam", "clap": "clap-2", "closed_hat": "hat-dark"}


@dataclass(frozen=True)
class Take:
    """A loop, its layers, and variants that replace (or with None remove) some of them."""

    loop: Callable[[], Loop]
    folder: str
    name: str  # Of the main file.
    hall_seconds: float
    parts: Mapping[str, Part]
    variants: Mapping[str, Mapping[str, Part | None]] = field(default_factory=dict)


DARK = {
    "kick": Part(-16.0, layers.kick(DARK_KIT)),
    "snare": Part(-17.5, layers.snare(DARK_KIT)),
    "hats": Part(-27.0, layers.hats(DARK_KIT)),
    "percussion": Part(-32.0, layers.percussion(DARK_KIT)),
    "808": Part(-15.0, layers.bass(drive=7.0, top_hz=2800)),
    "pad": Part(-24.0, layers.warm_pad),
    "atmosphere": Part(-31.0, layers.drone),
    "melody": Part(-21.0, layers.piano_melody),
    "counter": Part(-24.0, layers.glass_counter),
    "octave": Part(-27.0, layers.low_octave),
    "pluck": Part(-27.0, layers.soft_pluck),
    "transitions": Part(-25.0, layers.transitions(crash=0.5, reverse=0.4)),
}
# Off by default: it was annoying. Not rendered into any file.
TEXTURE = Part(-36.0, layers.vinyl)

_SUPPORT = ("counter", "octave", "pluck")


def _only(name: str) -> dict[str, None]:
    return {other: None for other in _SUPPORT if other != name}


def _hard(motif: str, part: Part, **others: Part) -> dict[str, Part]:
    return {
        "kick": Part(-14.5, layers.kick(HARD_KIT)),
        "snare": Part(-16.5, layers.snare(HARD_KIT)),
        "hats": Part(-29.0, layers.hats(HARD_KIT)),
        "808": Part(-13.5, layers.bass(drive=9.0, top_hz=4200)),
        motif: part,
        **others,
    }


TAKES = {
    "dark": Take(
        LOOPS["dark"],
        "dark",
        "1-main",
        3.4,
        DARK,
        {
            "2-counter-only": _only("counter"),
            "3-octave-only": _only("octave"),
            "4-pluck-only": _only("pluck"),
            "5-bell": {"melody": Part(-21.0, layers.bell_melody)},
            "6-alone": dict.fromkeys(_SUPPORT),
        },
    ),
    "hard-a": Take(
        LOOPS["hard-a"],
        "hard",
        "A-weight",
        2.6,
        _hard(
            "brass",
            Part(-21.0, layers.brass_motif),
            atmosphere=Part(-32.0, layers.drone),
            groan=Part(-27.0, layers.metal_groan),
            transitions=Part(-25.0, layers.transitions(boom=1.0, swell=0.5)),
        ),
    ),
    "hard-b": Take(
        LOOPS["hard-b"],
        "hard",
        "B-machine",
        1.6,
        _hard(
            "strings",
            Part(-22.0, layers.stopped(layers.string_motif, (3, 7))),
            percussion=Part(-25.0, layers.stopped(layers.percussion({}), (7,))),
            hats=Part(-28.0, layers.stopped(layers.hats(HARD_KIT), (7,))),
            growl=Part(-25.0, layers.stopped(layers.low_growl, (7,))),
            transitions=Part(-26.0, layers.transitions(boom=1.0, reverse=0.35)),
        ),
    ),
    "hard-c": Take(
        LOOPS["hard-c"],
        "hard",
        "C-void",
        5.0,
        _hard(
            "piano",
            Part(-20.0, layers.dark_piano),
            snare=Part(-18.0, layers.snare({"snare": "snare-dry"}, send=0.55, hall=True)),
            choir=Part(-29.0, layers.dark_choir),
            transitions=Part(-27.0, layers.transitions(boom=0.8, swell=0.6)),
        ),
    ),
}


@dataclass(frozen=True)
class Rendered:
    loop: Loop
    stems: dict[str, np.ndarray]  # Of the main loop, after the gain that gives the headroom.
    files: dict[str, np.ndarray]  # Name: one round of the loop, mastered and at the common loudness.
    variant_stems: dict[str, dict[str, np.ndarray | None]]  # Name: only what differs from the main loop.
    premix_gain: float
    drive_db: float


def studio(take: Take) -> Studio:
    return Studio(take.loop(), take.hall_seconds)


def render(take: Take) -> Rendered:
    """One take, not yet at the common loudness of all files."""
    room = studio(take)
    stems = {name: room.stem(part) for name, part in take.parts.items()}
    gain = dsp.db(HEADROOM_DB) / np.abs(mix.total(stems)).max()
    stems = {name: stem * gain for name, stem in stems.items()}
    premix = mix.total(stems)
    drive = mix.drive_for(premix, MASTER_LUFS)

    files = {take.name: mix.master(premix, drive)}
    variant_stems = {}
    for name, changes in take.variants.items():
        new = {stem: None if part is None else room.stem(part) * gain for stem, part in changes.items()}
        variant_stems[name] = new
        # The same gains and the same master as the main loop, so that only the named stems differ.
        kept = {stem: value for stem, value in (stems | new).items() if value is not None}
        files[name] = mix.master(mix.total(kept), drive)
    return Rendered(room.loop, stems, files, variant_stems, gain, drive)


def matched(rendered: Mapping[str, Rendered]) -> float:
    """Brings every file to the loudness of the quietest one, by turning down. Returns that loudness."""
    levels = {
        (take, name): mix.measured(audio)
        for take, each in rendered.items()
        for name, audio in each.files.items()
    }
    target = min(levels.values())
    for (take, name), level in levels.items():
        rendered[take].files[name] *= dsp.db(target - level)
    return target


def render_all() -> dict[str, Rendered]:
    """Every take, with every file at the same loudness."""
    rendered = {name: render(take) for name, take in TAKES.items()}
    matched(rendered)
    return rendered


def write_sound_test(directory: Path, rendered: Mapping[str, Rendered]) -> None:
    for take_id, result in rendered.items():
        take = TAKES[take_id]
        folder = directory / take.folder
        # A folder of one take keeps its stems directly, a folder of several has one stems folder for each.
        alone = sum(other.folder == take.folder for other in TAKES.values()) == 1
        stems = folder / "stems" if alone else folder / "stems" / take.name
        stems.mkdir(parents=True, exist_ok=True)
        for name, audio in sorted(result.files.items()):
            (folder / f"{name}.wav").write_bytes(encode_wav(np.tile(audio, (ROUNDS, 1))))
        (folder / f"{take.name}.mid").write_bytes(write_midi(result.loop))
        for name, stem in result.stems.items():
            (stems / f"{name}.wav").write_bytes(encode_wav(stem))
