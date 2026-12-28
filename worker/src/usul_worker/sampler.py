"""Renders a beat with a kit."""

import math
from collections.abc import Iterator
from fractions import Fraction
from typing import Protocol

import numpy as np

from usul_worker.beat.model import (
    DARBUKA,
    PPQ,
    Beat,
    Mix,
    MixPreset,
    NoteEvent,
    Pattern,
    Stroke,
    StrokePreset,
)
from usul_worker.filters import high_shelf, shorter_tail
from usul_worker.kit import Kit, KitError
from usul_worker.pitch import tuned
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
        pattern = beat.audible
        missing = set(pattern.strokes) - set(self.kit.sounds)
        if missing:
            raise KitError(f"kit {self.kit.name} has no sound for: {', '.join(sorted(missing))}")

        mix = np.zeros((sample_position(pattern, pattern.total_ticks), 2))
        # In the order of time for all strokes together. Another order could change the last bit of a sum.
        for _, sound, gain, start in self.hits(beat):
            _add_circular(mix, sound * gain, start)

        peak = np.abs(mix).max()
        return mix * (PEAK / peak)

    def hits(self, beat: Beat) -> Iterator[tuple[Stroke, np.ndarray, float, int]]:
        """Every hit in the order of time: its sound, gain and first frame, which can be before the loop."""
        pattern = beat.audible
        preset = beat.sounding_preset or MixPreset("none")
        events = sorted(pattern.events, key=pattern.position)
        voices = {stroke: self._voice(stroke, events, beat.mix, preset) for stroke in pattern.strokes}
        for event in events:
            sound, level, onset = next(voices[event.stroke])
            gain = (event.velocity / 127) ** 2 * 10 ** (level / 20)
            yield event.stroke, sound, gain, sample_position(pattern, pattern.position(event)) - onset

    def _voice(
        self, stroke: Stroke, events: list[NoteEvent], mix: Mix, preset: MixPreset
    ) -> Iterator[tuple[np.ndarray, float, int]]:
        """For every hit of a stroke: its sound, the level in dB, and the frame where the stroke begins."""
        sound, own = self.kit.sounds[stroke], preset.of(stroke)
        semitones = mix.semitones(stroke) + (preset.darbuka_semitones if stroke in DARBUKA else 0)
        level = sound.gain_db + own.gain_db + mix.of(stroke).gain_db
        onset = math.floor(sound.onset_frames / 2 ** (semitones / 12) + 0.5)
        # A loop has many hits of few takes, so each take is prepared once.
        ready: dict[tuple[int, int], np.ndarray] = {}
        velocities = [event.velocity for event in events if event.stroke == stroke]
        for layer, take in self.kit.choose_takes(stroke, velocities):
            if (layer, take) not in ready:
                processed = _processed(sound.layers[layer].takes[take], semitones, own)
                ready[layer, take] = processed * _pan(sound.pan)
            yield ready[layer, take], level, onset


def _processed(take: np.ndarray, semitones: float, preset: StrokePreset) -> np.ndarray:
    take = tuned(take, semitones)
    if preset.shelf:
        take = high_shelf(take, preset.shelf.hz, preset.shelf.gain_db)
    if preset.tail:
        take = shorter_tail(take, preset.tail.hold_ms, preset.tail.decay_ms)
    return take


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
