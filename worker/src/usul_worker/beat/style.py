"""A style of the rap studio, as the generator sees it. usul_worker.style_file reads it from its file.

Standard library only. A step is a 16th note. A "cell" is two bars.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field

# The steps of an even and of an odd bar.
Cell = tuple[tuple[float, ...], tuple[float, ...]]


@dataclass(frozen=True, slots=True)
class Roll:
    every: int  # Ticks between two hits.
    steps: int
    velocity: tuple[int, int]  # From, to.
    tune: tuple[float, float]  # Half steps, from, to.


# A note of a bass figure: step within two bars, steps, degree over the chord or "lead", slide.
Written = tuple[float, float, int | str, bool]


@dataclass(frozen=True)
class Bass:
    cells: tuple[Cell, ...]  # Where notes start. Empty: they follow the kicks.
    follow_chance: float
    between_chance: float
    max_steps: int  # A note is cut off after this many steps. 0: it holds until the next one.
    min_steps: int  # A note that would start sooner after the one before is left out.
    pitches: Mapping[str, float]  # root, fifth, octave, step: weights.
    slide_at: tuple[int, ...]  # Steps within the two bars of a chord.
    slide_chance: float
    slide_to: Mapping[str, float]
    # Finished figures of two bars instead of all of the above. A song has two: the second one answers.
    figures: tuple[tuple[Written, ...], ...] = ()


@dataclass(frozen=True, slots=True)
class Fill:
    """What the drums play instead at the end of a bar: the steps of each lane."""

    start: int
    kick: tuple[float, ...] = ()
    snare: tuple[float, ...] = ()
    closed_hat: tuple[float, ...] = ()
    open_hat: tuple[float, ...] = ()


@dataclass(frozen=True, slots=True)
class Gap:
    """Some tracks stop for a moment."""

    bar: int
    step: int
    steps: int
    tracks: tuple[str, ...]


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
    colour: str  # Which of the style's harmonies and motifs goes with it.
    # A kick that starts sooner after the one before is left out. The 808 is written before that.
    kick_min_steps: int = 1
    levels: Mapping[str, float] = field(default_factory=dict)  # dB on top of the mix, by track.
    swing: float = 0.0  # How late every second 16th note is, as a part of a step. It moves all tracks.
    # A letter for each two bars of eight. Kick, 808, hats and snare have another figure for each letter.
    # Empty: the same figure all the time.
    form: str = ""
    answer: Cell | None = None  # The backbeat where the letter is b.
    quiet: tuple[Cell, ...] = ()  # Soft snare hits between the loud ones, one of these.
    fills: tuple[Fill, ...] = ()  # At the end of the last bar, sometimes of the fourth.
    drops: tuple[tuple[Gap, ...], ...] = ()  # Moments in which drums or 808 stop, one of these.
    verse: str = ""  # The groove that the verses play instead, with the same sounds.
    late: Mapping[str, int] = field(default_factory=dict)  # Ticks behind the beat, by track.

    def letter(self, bar: int) -> int:
        return ord(self.form[bar // 2 % len(self.form)]) - ord("a") if self.form else 0

    def backbeat_of(self, bar: int) -> tuple[float, ...]:
        cell = self.answer if self.answer and self.letter(bar) == 1 else self.backbeat
        return cell[bar % 2]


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
    like_hook: bool = False  # Plays the drums and 808 of the hook, not a variation of them.
    beats_from: int = 0  # Sections with other numbers get other turns, rolls and 808 notes.
    # Movement in a verse: bars in which the motif answers quietly, the bar from which soft percussion plays,
    # and the number of bars in which the pads open and close once.
    answer_bars: tuple[int, ...] = ()
    percussion_from_bar: int = 0
    breathe_bars: int = 0
    # Change between repeats: another motif, for the whole section or from a bar on, the extra layers of the
    # colour, and bars that open with a cymbal.
    motif_turn: int = 0
    turn_from_bar: int = 0  # 0: no change inside the section.
    lifted: bool = False
    crash_bars: tuple[int, ...] = ()


@dataclass(frozen=True)
class Entry:
    section: str
    start: tuple[str, ...] = ()  # impact, boom, crash
    end: tuple[str, ...] = ()  # riser, reverse, swell, drop, roll, fill, sweep, stop


@dataclass(frozen=True)
class Music:
    """Harmony and motifs as MIDI notes in the reference key: from the style file, or from beat/writing.py. A
    note can have a velocity as its last number.
    """

    beds: Mapping[str, tuple[tuple[int, ...], ...]]  # Track: chords, one for two bars.
    motif_track: str
    motifs: tuple[tuple[tuple[int, int, int, int], ...], ...]  # (bar, step, steps, pitch) of eight bars.
    accents: Mapping[str, tuple[tuple[int, int, int, int], ...]]
    lift: Mapping[str, tuple[tuple[int, int, int, int], ...]]  # Layers of the lifted sections only.
    form: str = ""  # The arrangement of its songs. Empty: the one of the style.
    hall_seconds: float = 0  # 0: the hall of the style.
    levels: Mapping[str, float] = field(default_factory=dict)  # dB on top of the mix, by track.
    opening: int | None = None  # The motif a song starts with. None: the seed picks one.
    instruments: Mapping[str, str] = field(default_factory=dict)  # Of lead, keys and second.


@dataclass(frozen=True)
class Progression:
    mode: str
    chords: tuple[tuple[int, str], ...]  # Half steps above the tonic, kind. 4 or 8 of them.

    def chord_at(self, bar: int) -> tuple[int, str]:
        return self.chords[bar * len(self.chords) // 8]


@dataclass(frozen=True, slots=True)
class Comp:
    """One hit of a chord instrument. `voices`: all, top (without the lowest), or the number of one note."""

    step: float  # Within two bars.
    steps: float
    velocity: int
    voices: str


@dataclass(frozen=True)
class Palette:
    """Instruments that go together. An empty text: the layer is not there."""

    lead: str
    middle: int  # The MIDI note around which the lead plays.
    keys: str = ""
    comps: tuple[str, ...] = ()
    pad: str = ""
    second: str = ""
    second_middle: int = 72
    rhythms: tuple[str, ...] = ()  # Empty: all of the style.
    hall_seconds: float = 0
    levels: Mapping[str, float] = field(default_factory=dict)


@dataclass(frozen=True)
class Writing:
    """The material that beat/writing.py makes the music of a song from."""

    progressions: tuple[Progression, ...]
    rhythms: Mapping[str, tuple[tuple[float, float], ...]]  # (step, steps) of two bars.
    comps: Mapping[str, tuple[Comp, ...]]
    palettes: tuple[Palette, ...]
    beds: tuple[str, ...]  # atmosphere, growl, haze: what always plays under it.


@dataclass(frozen=True)
class Heard:
    """Seeds approved by ear before a style got more material. They keep what they were made from."""

    seeds: tuple[int, ...]
    grooves: tuple[str, ...]
    palettes: int  # The first so many.


@dataclass(frozen=True)
class Style:
    id: str
    name: str
    streams: str  # The id the random streams are named after: a variant of a style keeps its rhythm.
    tempo: tuple[int, int]
    mode: str
    reference_tonic: int  # The pitch class the music was written in.
    chord_roots: tuple[int, ...]  # Semitones above the tonic, one chord for two bars.
    bass_range: tuple[int, int]
    grooves: Mapping[str, Groove]
    bass_patches: Mapping[str, Mapping[str, float]]
    pads: tuple[str, ...]  # Pad sounds to choose from.
    music: Mapping[str, Music]  # By colour.
    sections: Mapping[str, Section]
    arrangement: tuple[Entry, ...]
    longer: Mapping[str, tuple[Entry, ...]]  # The arrangements \"3min\" and \"4min\".
    hall_seconds: float
    lufs: Mapping[str, float]  # Loudness of each stem in the hook: the balance.
    # Other arrangements, by name and length. A colour of the music asks for one.
    forms: Mapping[str, Mapping[str, tuple[Entry, ...]]] = field(default_factory=dict)
    # The sounds that can be chosen for each layer, see beat/choice.py.
    choices: Mapping[str, tuple[str, ...]] = field(default_factory=dict)
    writing: Writing | None = None  # None: the music is finished.
    auto: tuple[
        str, ...
    ] = ()  # The grooves that seeds are given. Others can be chosen.
    heard: Heard | None = None

    def arrangement_of(self, colour: str, length: str) -> tuple[Entry, ...]:
        form = self.music[colour].form
        if form:
            return self.forms[form][length]
        return self.arrangement if length == "2min" else self.longer[length]

    def hall_of(self, colour: str) -> float:
        return self.music[colour].hall_seconds or self.hall_seconds

    def level_of(self, groove: str, colour: str, track: str) -> float:
        """The loudness of a stem in a song with this groove and this music, in LUFS."""
        levels = self.grooves[groove].levels
        return self.lufs[track] + levels.get(track, 0) + self.music[colour].levels.get(track, 0)
