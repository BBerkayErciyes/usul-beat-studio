"""Shared helpers and Hypothesis strategies."""

from hypothesis import strategies as st

from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.model import MAX_SEED, Beat, BeatParameters, Tempo, TempoUnit
from usul_worker.usul_template import load_usul, playable_usuls

ROMAN = "roman-9-8-2223"
DARBUKA = "darbuka-4-4-maqsum"
USULS = {usul_id: load_usul(usul_id) for usul_id in playable_usuls()}


def make_beat(
    usul_id=ROMAN,
    bpm=110,
    unit="quarter",
    seed=1,
    density=0.5,
    variation=0.4,
    groove=0.5,
    model="rule-based",
) -> Beat:
    parameters = BeatParameters(usul_id, Tempo(bpm, TempoUnit(unit)), seed, density, variation, groove)
    return generate_beat(USULS[usul_id], parameters, GROOVE_MODELS[model])


@st.composite
def beats(draw, usul_ids=tuple(USULS), models=tuple(GROOVE_MODELS)):
    usul = USULS[draw(st.sampled_from(usul_ids))]
    unit = draw(st.sampled_from(list(TempoUnit)))
    low = int(usul.min_tempo.quarter_bpm / unit.quarters)
    high = int(usul.max_tempo.quarter_bpm / unit.quarters)
    amount = st.floats(0, 1)
    return make_beat(
        usul.id,
        draw(st.integers(low, high)),
        unit,
        draw(st.integers(0, MAX_SEED)),
        draw(amount),
        draw(amount),
        draw(amount),
        draw(st.sampled_from(models)),
    )
