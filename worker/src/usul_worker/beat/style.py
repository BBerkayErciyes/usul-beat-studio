"""A style of the rap studio, as the generator sees it. usul_worker.style_file reads it from its file.

Standard library only. A step is a 16th note. A "cell" is two bars.
"""

from collections.abc import Mapping
from dataclasses import dataclass

# The steps of an even and of an odd bar.
Cell = tuple[tuple[float, ...], tuple[float, ...]]


@dataclass(frozen=True, slots=True)
class Roll:
    every: int  # Ticks between two hits.
    steps: int
    velocity: tuple[int, int]  # From, to.
    tune: tuple[float, float]  # Half steps, from, to.


@dataclass(frozen=True)
class Bass:
    cells: tuple[Cell, ...]  # Where notes start. Empty: they follow the kicks.
    follow_chance: float
    between_chance: float
    max_steps: int  # A note is cut off after this many steps. 0: it holds until the next one.
    pitches: Mapping[str, float]  # root, fifth, octave, step: weights.
    slide_at: tuple[int, ...]  # Steps within the two bars of a chord.
    slide_chance: float
    slide_to: Mapping[str, float]


@dataclass(frozen=True)
class Groove:
    """One way of playing the drums and the 808. Two grooves are meant to be told apart at once."""

    kick_cells: tuple[Cell, ...]
    kick_turns: tuple[tuple[float, ...], ...]
    backbeat: Cell
    backbeat_lanes: tuple[str, ...]  # snare, clap
    ghosts: tuple[tuple[float, ...], ...]  # Extra snare hits before a new phrase.
    hat_pulses: tuple[tuple[float, ...], ...]  # One bar. Fractions of a step make triplets.
    rolls: tuple[Roll, ...]
    roll_starts: tuple[int, ...]
    rolls_per_loop: tuple[int, int]
    open_hats: tuple[tuple[tuple[int, int], ...], ...]  # (bar, step)
    percussion_lane: str
    percussion: tuple[Cell, ...]
    bass: Bass
    sounds: Mapping[str, tuple[str, ...]]  # kick, snare, hat, 808: the ids to choose from.


@dataclass(frozen=True, slots=True)
class Gap:
    """Some tracks stop for a moment."""

    bar: int
    step: int
    steps: int
    tracks: tuple[str, ...]


@dataclass(frozen=True)
class Section:
    bars: int
    tracks: tuple[str, ...]
    voice_room: bool = False
    filter: str = ""  # "opens" or "closes": a low pass on everything that is not drums.
    hats_from_bar: int = 0
    drums_until_bar: int = 0  # 0: to the end.
    other_groove: bool = False  # A beat switch: another groove with other sounds and another motif.
    gaps: tuple[Gap, ...] = ()


@dataclass(frozen=True)
class Entry:
    section: str
    start: tuple[str, ...] = ()  # impact, crash
    end: tuple[str, ...] = ()  # riser, reverse, drop, fill, sweep, stop


@dataclass(frozen=True)
class Music:
    """The hand-written harmony and motifs, as MIDI notes in the reference key. Generated ones are phase 3."""

    beds: Mapping[str, tuple[tuple[int, ...], ...]]  # Track: chords, one for two bars.
    motif_track: str
    motifs: tuple[tuple[tuple[int, int, int, int], ...], ...]  # (bar, step, steps, pitch) of eight bars.
    accents: Mapping[str, tuple[tuple[int, int, int, int], ...]]


@dataclass(frozen=True)
class Style:
    id: str
    name: str
    tempo: tuple[int, int]
    mode: str
    reference_tonic: int  # The pitch class the music was written in.
    chord_roots: tuple[int, ...]  # Semitones above the tonic, one chord for two bars.
    bass_range: tuple[int, int]
    grooves: Mapping[str, Groove]
    bass_patches: Mapping[str, Mapping[str, float]]
    pads: tuple[str, ...]  # Pad sounds to choose from.
    music: Music
    sections: Mapping[str, Section]
    arrangement: tuple[Entry, ...]
    hall_seconds: float
    lufs: Mapping[str, float]  # Loudness of each stem in the hook: the balance.
