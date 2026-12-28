"""Performances as windows of features and targets, computed with the code that runs the model."""

from dataclasses import dataclass

import numpy as np
from usul_worker.beat.learned import (
    FEATURES,
    OFFSET_EDGES,
    ONE,
    STEPS,
    VELOCITY_EDGES,
    VOICES,
    bin_of,
    combination_of,
    features,
)

from usul_ml.groove_data import Performance

WINDOW = 8 * STEPS


@dataclass
class Windows:
    inputs: np.ndarray  # window x step x FEATURES
    combinations: np.ndarray  # window x step
    velocities: np.ndarray  # window x step x voice, the range. -1 where the voice is silent
    offsets: np.ndarray
    mask: np.ndarray  # window x step, false after the end of a performance
    performance: np.ndarray  # window: index in the list of performances

    def __len__(self) -> int:
        return len(self.inputs)


def windows_of(performances: list[Performance], hop: int) -> Windows:
    """Windows of 8 bars that start every `hop` steps, so a window starts a phrase of four."""
    starts = [
        (number, start)
        for number, performance in enumerate(performances)
        for start in range(0, max(1, len(performance.steps) - WINDOW + hop), hop)
    ]
    shape = (len(starts), WINDOW)
    result = Windows(
        inputs=np.zeros((*shape, FEATURES), np.float32),
        combinations=np.zeros(shape, np.int64),
        velocities=np.full((*shape, len(VOICES)), -1, np.int64),
        offsets=np.full((*shape, len(VOICES)), -1, np.int64),
        mask=np.zeros(shape, bool),
        performance=np.array([number for number, _ in starts]),
    )
    for row, (number, start) in enumerate(starts):
        performance = performances[number]
        steps = performance.steps[start : start + WINDOW]
        for at, step in enumerate(steps):
            values = features(steps[:at], performance.style_index, performance.bpm)
            result.inputs[row, at] = np.array(values, np.float32) / ONE
            result.combinations[row, at] = combination_of(step)
            result.mask[row, at] = True
            for voice, hit in enumerate(step):
                if hit:
                    result.velocities[row, at, voice] = bin_of(VELOCITY_EDGES, hit[0])
                    result.offsets[row, at, voice] = bin_of(OFFSET_EDGES, hit[1])
    return result
