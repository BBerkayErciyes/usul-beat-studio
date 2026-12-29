"""Notes of a rap loop: drums with their lane, and pitched instruments. Standard library only.

This is the start of the song model of docs/design/rap-beat-maker.md: one section, no arrangement yet.
"""

from collections.abc import Mapping
from dataclasses import dataclass, replace

from usul_worker.beat.model import PPQ

STEP = PPQ // 4  # A 16th note.
BAR = 4 * PPQ
GRID = 10  # Admits 64th notes (30) and 16th and 32nd triplets (80, 40).


@dataclass(frozen=True, slots=True, order=True)
class Note:
    tick: int
    length: int
    # MIDI note number. 0 for a drum, whose lane says what it is.
    pitch: int = 0
    velocity: int = 100
    lane: str = ""
    # 808 only: the pitch glides here from the note before, without a new attack.
    slide: bool = False
    # Drums only: half steps up or down, for a hat roll that rises or falls.
    tune: float = 0.0


@dataclass(frozen=True, slots=True)
class Loop:
    id: str
    title: str
    bpm: int  # Quarter notes per minute.
    bars: int
    tracks: Mapping[str, tuple[Note, ...]]

    @property
    def total_ticks(self) -> int:
        return self.bars * BAR

    @property
    def seconds_per_tick(self) -> float:
        return 60 / self.bpm / PPQ


def cut(notes: tuple[Note, ...], start: int, end: int) -> tuple[Note, ...]:
    """Removes what starts between two ticks and shortens what rings into them."""
    result = []
    for note in notes:
        if start <= note.tick < end:
            continue
        if note.tick < start < note.tick + note.length:
            note = replace(note, length=start - note.tick)
        result.append(note)
    # A slide needs the note that it continues.
    for number, note in enumerate(result):
        if note.slide and (number == 0 or result[number - 1].tick + result[number - 1].length != note.tick):
            result[number] = replace(note, slide=False)
    return tuple(result)
