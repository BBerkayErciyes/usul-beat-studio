"""Click tracks for recordings: a count-in, then whole bars for at least two minutes."""

import math
from dataclasses import dataclass
from enum import Enum
from fractions import Fraction

import numpy as np

from usul_worker.beat.model import Tempo, Usul
from usul_worker.wav import SAMPLE_RATE

COUNT_IN_BARS = 2
PLAYING_SECONDS = 120
CLICK_SECONDS = 0.03


class Level(Enum):
    """Frequency in Hz and peak of a click."""

    DOWNBEAT = (2000, 0.9)
    GROUP = (1500, 0.6)
    BEAT = (1000, 0.3)


@dataclass(frozen=True, slots=True)
class Click:
    frame: int
    level: Level


def click_bars(usul: Usul, tempo: Tempo) -> int:
    """Count-in included. The playing time is rounded up, so the track ends with a full bar."""
    return COUNT_IN_BARS + math.ceil(PLAYING_SECONDS / _seconds(usul, tempo, usul.meter[0]))


def clicks(usul: Usul, tempo: Tempo) -> list[Click]:
    """One click per beat of the meter, so nine per bar in 9/8."""
    beats = usul.meter[0]
    group_starts = {group.start // usul.beat_ticks for group in usul.group_ticks}
    levels = [
        Level.DOWNBEAT if beat == 0 else Level.GROUP if beat in group_starts else Level.BEAT
        for beat in range(beats)
    ]
    return [
        Click(_frame(usul, tempo, index), levels[index % beats])
        for index in range(click_bars(usul, tempo) * beats)
    ]


def render_click_track(usul: Usul, tempo: Tempo) -> np.ndarray:
    """Mono samples. A click starts at full level exactly on its frame, so it can be found again."""
    track = np.zeros((_frame(usul, tempo, click_bars(usul, tempo) * usul.meter[0]), 1))
    sounds = {level: _sound(*level.value) for level in Level}
    for click in clicks(usul, tempo):
        sound = sounds[click.level]
        track[click.frame : click.frame + len(sound)] += sound
    return track


def _seconds(usul: Usul, tempo: Tempo, beats: int) -> Fraction:
    """Exact time of a number of beats. A MIDI tempo is rounded, and that adds up over two minutes."""
    return Fraction(4 * beats, usul.meter[1]) * 60 / tempo.quarter_bpm


def _frame(usul: Usul, tempo: Tempo, beats: int) -> int:
    return round(_seconds(usul, tempo, beats) * SAMPLE_RATE)


def _sound(frequency: float, peak: float) -> np.ndarray:
    time = np.arange(round(CLICK_SECONDS * SAMPLE_RATE)) / SAMPLE_RATE
    fade = 1 - time / CLICK_SECONDS
    return (peak * np.cos(2 * np.pi * frequency * time) * np.exp(-time / 0.008) * fade).reshape(-1, 1)
