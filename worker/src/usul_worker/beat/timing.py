"""Where a tick is in the audio."""

from fractions import Fraction

from usul_worker.beat.model import PPQ, Pattern

SAMPLE_RATE = 44100


def sample_position(pattern: Pattern, tick: int) -> int:
    """The frame of a tick. Uses the tempo that is stored in the MIDI file."""
    microseconds = Fraction(tick * pattern.tempo.microseconds_per_quarter, PPQ)
    return round(microseconds * SAMPLE_RATE / 1_000_000)
