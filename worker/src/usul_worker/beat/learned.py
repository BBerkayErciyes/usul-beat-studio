"""A learned drum kit part for 4/4, see docs/design/phase-2-learned-drums.md.

Everything that decides a note is integer arithmetic, so the same input gives the same events on every
platform. ml/ uses the same voices, ranges and features to train.
"""

import base64
import struct
from collections.abc import Sequence
from itertools import compress
from operator import mul
from random import Random
from typing import Any, Protocol

from usul_worker.beat.chance import chance
from usul_worker.beat.model import BARS, BeatParameters, NoteEvent, Role, Stroke, Track, Usul
from usul_worker.beat.pattern import BIG_FILL_BAR, SHORT_FILL_BAR, VARIED_BARS

VOICES = (Stroke.KICK, Stroke.SNARE, Stroke.CLOSED_HAT, Stroke.OPEN_HAT)
COMBINATIONS = 1 << len(VOICES)  # Bit i of a combination: voice i plays.
STEPS = 16
STEP_TICKS = 120
PHRASE_BARS = 4
STYLES = ("rock", "funk", "hiphop", "other")

# Lower limits of the ranges, and the end of the last one.
VELOCITY_EDGES = (1, 16, 32, 48, 64, 80, 96, 112, 128)
OFFSET_EDGES = (-59, -36, -22, -12, -5, 2, 9, 18, 32, 60)
VELOCITY_BINS = len(VELOCITY_EDGES) - 1
OFFSET_BINS = len(OFFSET_EDGES) - 1
MAX_OFFSET = 59

ONE = 1 << 12  # Weights, states, features and logits have 12 bits after the point.
FEATURES = 5 * len(VOICES) + STEPS + PHRASE_BARS + len(STYLES) + 1

# One step: per voice None, or (velocity, offset).
Step = tuple[tuple[int, int] | None, ...]
SILENCE: Step = (None,) * len(VOICES)


def combination_of(step: Step) -> int:
    return sum(1 << voice for voice, hit in enumerate(step) if hit)


def bin_of(edges: tuple[int, ...], value: int) -> int:
    return next(index for index in range(len(edges) - 1) if value < edges[index + 1])


def features(history: Sequence[Step], style: int, quarter_bpm: int) -> list[int]:
    """The input of the next step, after the steps in history."""
    index = len(history)
    previous = history[-1] if history else SILENCE
    bar_ago = history[-STEPS] if index >= STEPS else SILENCE
    values = [ONE if hit else 0 for hit in previous]
    values += [hit[0] * ONE // 127 if hit else 0 for hit in previous]
    values += [hit[1] * ONE // 60 if hit else 0 for hit in previous]
    values += [ONE if hit else 0 for hit in bar_ago]
    values += [hit[0] * ONE // 127 if hit else 0 for hit in bar_ago]
    values += [ONE if step == index % STEPS else 0 for step in range(STEPS)]
    values += [ONE if bar == index // STEPS % PHRASE_BARS else 0 for bar in range(PHRASE_BARS)]
    values += [ONE if each == style else 0 for each in range(len(STYLES))]
    values.append((max(60, min(180, quarter_bpm)) - 60) * ONE // 120)
    return values


class Prediction(Protocol):
    combinations: list[int]  # One logit per combination.

    def details(self, combination: int) -> list[tuple[list[int], list[int]]]:
        """Per voice the logits of its velocity ranges and of its offset ranges."""
        ...


class DrumModel(Protocol):
    exp_table: Sequence[int]

    def start(self) -> Any: ...

    def step(
        self, state: Any, history: Sequence[Step], style: int, quarter_bpm: int
    ) -> tuple[Any, Prediction]: ...


def drum_model(content: dict[str, Any]) -> DrumModel:
    """A model from the content of its file."""
    kinds = {"gru": GruModel, "frequency": FrequencyModel}
    if content.get("format") != 1 or content.get("kind") not in kinds:
        raise ValueError("not a drum model file")
    return kinds[content["kind"]](content)


class GruModel:
    """A GRU as PyTorch defines it, with tables instead of sigmoid, tanh and exp."""

    def __init__(self, content: dict[str, Any]) -> None:
        self.hidden = content["hidden"]
        self.exp_table = _numbers(content["tables"]["exp"], "I")
        self._sigmoid = _numbers(content["tables"]["sigmoid"], "h")
        self._tanh = _numbers(content["tables"]["tanh"], "h")
        weights = content["weights"]
        hidden = self.hidden
        outputs = len(VOICES) * (VELOCITY_BINS + OFFSET_BINS)
        self._input = _Matrix(weights["input"], weights["input_bias"], 3 * hidden, FEATURES)
        self._recurrent = _Matrix(weights["recurrent"], weights["recurrent_bias"], 3 * hidden, hidden)
        self._combination = _Matrix(weights["combination"], weights["combination_bias"], COMBINATIONS, hidden)
        self._detail = _Matrix(weights["detail"], weights["detail_bias"], outputs, hidden + len(VOICES))

    def start(self) -> list[int]:
        return [0] * self.hidden

    def step(
        self, state: list[int], history: Sequence[Step], style: int, quarter_bpm: int
    ) -> tuple[list[int], "_GruPrediction"]:
        hidden = self.hidden
        from_input = self._input(features(history, style, quarter_bpm))
        from_state = self._recurrent(state)
        sigmoid, tanh = self._sigmoid, self._tanh
        new = []
        for i in range(hidden):
            reset = sigmoid[_index((from_input[i] + from_state[i]) >> 12)]
            keep = sigmoid[_index((from_input[hidden + i] + from_state[hidden + i]) >> 12)]
            candidate = tanh[
                _index((from_input[2 * hidden + i] + (reset * from_state[2 * hidden + i] >> 12)) >> 12)
            ]
            new.append(((ONE - keep) * candidate + keep * state[i]) >> 12)
        return new, _GruPrediction(self, new)

    def combination_logits(self, state: list[int]) -> list[int]:
        return [value >> 12 for value in self._combination(state)]

    def detail_logits(self, state: list[int], combination: int) -> list[tuple[list[int], list[int]]]:
        x = state + [ONE if combination >> voice & 1 else 0 for voice in range(len(VOICES))]
        values = [value >> 12 for value in self._detail(x)]
        size = VELOCITY_BINS + OFFSET_BINS
        return [
            (values[at : at + VELOCITY_BINS], values[at + VELOCITY_BINS : at + size])
            for at in range(0, size * len(VOICES), size)
        ]


class _GruPrediction:
    def __init__(self, model: GruModel, state: list[int]) -> None:
        self._model, self._state = model, state
        self.combinations = model.combination_logits(state)

    def details(self, combination: int) -> list[tuple[list[int], list[int]]]:
        return self._model.detail_logits(self._state, combination)


class FrequencyModel:
    """The baseline: what is usual for a style on this step. It only serves the comparison."""

    def __init__(self, content: dict[str, Any]) -> None:
        self.exp_table = _numbers(content["tables"]["exp"], "I")
        self._styles = content["styles"]  # style -> step -> logits

    def start(self) -> None:
        return None

    def step(
        self, state: None, history: Sequence[Step], style: int, quarter_bpm: int
    ) -> tuple[None, "_FrequencyPrediction"]:
        return None, _FrequencyPrediction(self._styles[STYLES[style]][len(history) % STEPS])


class _FrequencyPrediction:
    def __init__(self, logits: dict[str, Any]) -> None:
        self.combinations = logits["combinations"]
        self._logits = logits

    def details(self, combination: int) -> list[tuple[list[int], list[int]]]:
        return list(zip(self._logits["velocities"], self._logits["offsets"], strict=True))


def weights_of(logits: Sequence[int], exp_table: Sequence[int]) -> list[int]:
    """Numbers in proportion to the probabilities that sampling uses."""
    highest, last = max(logits), len(exp_table) - 1
    return [exp_table[min(last, (highest - logit) >> 4)] for logit in logits]


def _draw(rng: Random, below: int) -> int:
    """A whole number from 0 to below - 1. random() has 53 bits."""
    return int(rng.random() * (1 << 53)) * below >> 53


def _choose(rng: Random, logits: Sequence[int], exp_table: Sequence[int]) -> int:
    weights = weights_of(logits, exp_table)
    target = _draw(rng, sum(weights))
    for index, weight in enumerate(weights):
        target -= weight
        if target < 0:
            return index
    raise AssertionError("unreachable")


def sample_step(model: DrumModel, prediction: Prediction, rng: Random, hit_bias: int = 0) -> Step:
    """hit_bias is added to a combination once for each voice in it."""
    logits = [
        logit + hit_bias * combination.bit_count()
        for combination, logit in enumerate(prediction.combinations)
    ]
    combination = _choose(rng, logits, model.exp_table)
    if not combination:
        return SILENCE
    step = []
    for voice, (velocities, offsets) in enumerate(prediction.details(combination)):
        if not combination >> voice & 1:
            step.append(None)
            continue
        low, high = _range(VELOCITY_EDGES, _choose(rng, velocities, model.exp_table))
        velocity = low + _draw(rng, high - low)
        low, high = _range(OFFSET_EDGES, _choose(rng, offsets, model.exp_table))
        step.append((velocity, low + _draw(rng, high - low)))
    return tuple(step)


# Product rules around the model.

MIN_MAIN_HITS = 4
MAIN_ATTEMPTS = 8
VELOCITY_LIMITS = {Stroke.KICK: 110, Stroke.SNARE: 110, Stroke.CLOSED_HAT: 80, Stroke.OPEN_HAT: 80}


class Sampling:
    """Writes bars one after another and remembers what was played."""

    def __init__(
        self, model: DrumModel, style: int, quarter_bpm: int, rng: Random, hit_bias: int = 0
    ) -> None:
        self._model, self._style, self._bpm = model, style, quarter_bpm
        self._rng, self._bias = rng, hit_bias
        self._state = model.start()
        self.history: list[Step] = []

    def bar(self, repeat: Sequence[Step] | None = None) -> list[Step]:
        """A new bar, or with `repeat` the given one again, which the model still reads."""
        for step in range(STEPS):
            self._state, prediction = self._model.step(self._state, self.history, self._style, self._bpm)
            self.history.append(
                repeat[step] if repeat else sample_step(self._model, prediction, self._rng, self._bias)
            )
        return self.history[-STEPS:]

    def main_bar(self) -> list[Step]:
        """The first bar. One with hardly anything in it is drawn again.

        The kick must be on a quarter note: elsewhere the darbuka can leave it no room.
        """
        state = self._state
        bar: list[Step] = []
        for _ in range(MAIN_ATTEMPTS):
            self._state, self.history = state, []
            bar = self.bar()
            hits = sum(hit is not None for step in bar for hit in step)
            if hits >= MIN_MAIN_HITS and any(step[0] for step in bar[::4]):
                break
        return bar


def generate_drums(
    usul: Usul,
    darbuka: Sequence[NoteEvent],
    parameters: BeatParameters,
    style: str,
    model: DrumModel,
    rng: Random,
) -> list[NoteEvent]:
    """Eight bars of the drum kit around a finished darbuka part."""
    bias = round((parameters.density - 0.5) * 2 * ONE)
    sampling = Sampling(model, STYLES.index(style), int(parameters.tempo.quarter_bpm), rng, bias)
    main = sampling.main_bar()
    bars = [main]
    for bar in range(1, BARS):
        new = bar in VARIED_BARS and chance(rng, parameters.variation)
        bars.append(sampling.bar(None if new else main))

    events = []
    for bar, steps in enumerate(bars):
        start = bar * usul.bar_ticks
        silent = {*range(STEPS)} - {(event.grid_tick - start) // STEP_TICKS for event in darbuka}
        fill = {SHORT_FILL_BAR: usul.short_fill, BIG_FILL_BAR: usul.big_fill}.get(bar, range(0))
        for step, hits in enumerate(steps):
            for voice, hit in zip(VOICES, hits, strict=True):
                if hit is None or not _has_room(voice, step, silent, fill):
                    continue
                velocity, offset = hit
                downbeat = step == 0
                events.append(
                    NoteEvent(
                        start + step * STEP_TICKS,
                        Track.TRAP,
                        voice,
                        Role.OPTIONAL,
                        max(1, min(VELOCITY_LIMITS[voice], velocity)),
                        0 if downbeat else round(offset * parameters.groove),
                    )
                )
    return events


def _has_room(voice: Stroke, step: int, silent: set[int], fill: range) -> bool:
    drum = voice in (Stroke.KICK, Stroke.SNARE)
    if step in fill:
        return drum and step % 4 == 0
    return step % (4 if drum else 2) == 0 or step in silent


def _range(edges: tuple[int, ...], index: int) -> tuple[int, int]:
    return edges[index], edges[index + 1]


def _index(value: int) -> int:
    """The place of a value from -8 to 8 in a table of 4096 entries."""
    index = (value + 8 * ONE) >> 4
    return 0 if index < 0 else 4095 if index > 4095 else index


def _numbers(text: str, code: str) -> tuple[int, ...]:
    data = base64.b64decode(text)
    return struct.unpack(f"<{len(data) // struct.calcsize(code)}{code}", data)


# Added to every field while the fields are summed, so that none of them is negative.
_ZERO = 1 << 63


class _Matrix:
    """A matrix with its bias, as `matrix @ vector + bias * ONE`.

    Each column is one long integer with 64 bits per row, so one multiplication in C does the work of a
    loop over the rows. The result is exact: no sum of a model comes near 2^63. This is what keeps a beat
    fast in the browser.
    """

    def __init__(self, weights: str, bias: str, rows: int, columns: int) -> None:
        values = _numbers(weights, "h")
        biases = _numbers(bias, "h")
        if len(values) != rows * columns or len(biases) != rows:
            raise ValueError("a weight matrix has the wrong size")
        self._columns = [_packed(values[column::columns]) for column in range(columns)]
        self._start = _packed([value * ONE for value in biases]) + _zeros(rows)
        self._fields = struct.Struct(f"<{rows}Q")

    def __call__(self, vector: Sequence[int]) -> list[int]:
        # Columns whose entry is 0 are left out, which is most of the input.
        total = sum(map(mul, compress(self._columns, vector), filter(None, vector)), self._start)
        return [value - _ZERO for value in self._fields.unpack(total.to_bytes(self._fields.size, "little"))]


def _zeros(rows: int) -> int:
    """_ZERO in every field."""
    return int.from_bytes(struct.pack(f"<{rows}Q", *[_ZERO] * rows), "little")


def _packed(values: Sequence[int]) -> int:
    """The sum of values[row] << 64 * row, built from bytes because shifting row by row is slow."""
    fields = struct.pack(f"<{len(values)}Q", *[value + _ZERO for value in values])
    return int.from_bytes(fields, "little") - _zeros(len(values))
