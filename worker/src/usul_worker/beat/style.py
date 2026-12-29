"""A style of the rap studio, as the generator sees it. usul_worker.style_file reads it from its file.

Standard library only. A step is a 16th note.
"""

from collections.abc import Mapping
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Roll:
    every: int  # Ticks between two hits.
    steps: int
    velocity: tuple[int, int]  # From, to.
    tune: tuple[float, float]  # Half steps, from, to.


@dataclass(frozen=True)
class Drums:
    kick_cells: tuple[tuple[tuple[int, ...], tuple[int, ...]], ...]
    kick_turns: tuple[tuple[int, ...], ...]
    snare_pickups: tuple[tuple[int, ...], ...]
    hat_pulses: tuple[tuple[int, ...], ...]
    rolls: tuple[Roll, ...]
    roll_starts: tuple[int, ...]
    rolls_per_loop: tuple[int, int]
    open_hats: tuple[tuple[tuple[int, int], ...], ...]  # (bar, step)
    snaps: tuple[tuple[tuple[int, int], ...], ...]


@dataclass(frozen=True)
class Bass:
    range: tuple[int, int]
    follow_chance: float
    between_chance: float
    pitches: Mapping[str, float]  # root, fifth, octave: weights.
    slide_chance: float
    slide_to: Mapping[str, float]  # octave, fifth: weights.


@dataclass(frozen=True)
class Style:
    id: str
    name: str
    tempo: tuple[int, int]
    mode: str
    chord_roots: tuple[int, ...]  # Semitones above the tonic, one chord for two bars.
    drums: Drums
    bass: Bass
    sounds: Mapping[str, tuple[str, ...]]  # kick, snare, hat, 808: the ids to choose from.
    bass_patches: Mapping[str, Mapping[str, float]]
