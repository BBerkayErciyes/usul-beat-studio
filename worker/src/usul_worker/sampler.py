"""Renders a beat with a kit."""

from fractions import Fraction
from typing import Protocol

import numpy as np

from usul_worker.beat.model import PPQ, Beat, Pattern, Stroke
from usul_worker.kit import Kit, KitError
from usul_worker.wav import SAMPLE_RATE

PEAK = 10 ** (-1 / 20)  # -1 dBFS


class BeatRenderer(Protocol):
    """Turns a beat into audio. The sampler is one implementation, an audio model could be another."""

    def render(self, beat: Beat) -> np.ndarray:
        """Return frames x 2 samples between -1 and 1, exactly as long as the beat."""
        ...


def sample_position(pattern: Pattern, tick: int) -> int:
    """The frame of a tick. Uses the tempo that is stored in the MIDI file."""
    microseconds = Fraction(tick * pattern.tempo.microseconds_per_quarter, PPQ)
    return round(microseconds * SAMPLE_RATE / 1_000_000)


class Sampler:
    def __init__(self, kit: Kit) -> None:
        self.kit = kit

    def render(self, beat: Beat) -> np.ndarray:
        pattern = beat.pattern
        missing = {event.stroke for event in pattern.events} - set(self.kit.sounds)
        if missing:
            raise KitError(f"kit {self.kit.name} has no sound for: {', '.join(sorted(missing))}")

        length = sample_position(pattern, pattern.total_ticks)
        mix = np.zeros((length, 2))
        turns: dict[tuple[Stroke, int], int] = {}
        for event in sorted(pattern.events, key=lambda event: event.tick):
            sound = self.kit.sounds[event.stroke]
            layer = sound.layer_for(event.velocity)
            turn = turns.get((event.stroke, layer), 0)
            turns[event.stroke, layer] = turn + 1
            takes = sound.layers[layer].takes
            gain = (event.velocity / 127) ** 2 * 10 ** (sound.gain_db / 20)
            _add_circular(
                mix, takes[turn % len(takes)] * _pan(sound.pan) * gain, sample_position(pattern, event.tick)
            )

        peak = np.abs(mix).max()
        return mix * (PEAK / peak)


def _pan(position: float) -> np.ndarray:
    """Constant power panning. The center is 1 on both sides."""
    angle = (position + 1) * np.pi / 4
    return np.array([np.cos(angle), np.sin(angle)]) * np.sqrt(2)


def _add_circular(mix: np.ndarray, sound: np.ndarray, start: int) -> None:
    """Add a sound. What passes the end continues at the beginning, so the file loops."""
    done = 0
    while done < len(sound):
        position = (start + done) % len(mix)
        count = min(len(sound) - done, len(mix) - position)
        mix[position : position + count] += sound[done : done + count]
        done += count
