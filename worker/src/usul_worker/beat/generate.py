"""Runs the pipeline: pattern, trap layer, groove."""

from random import Random

from usul_worker.beat.groove import GrooveModel, StraightGroove, apply_groove
from usul_worker.beat.model import Beat, BeatParameters, Pattern, Tempo, Usul, sort_events
from usul_worker.beat.pattern import anchor_events, generate_darbuka
from usul_worker.beat.trap import generate_trap, has_trap_layer


def generate_beat(usul: Usul, parameters: BeatParameters, groove_model: GrooveModel) -> Beat:
    parameters.check_against(usul)
    rng = Random(parameters.seed)

    events = generate_darbuka(usul, parameters, rng)
    if has_trap_layer(usul):
        events += generate_trap(usul, events, parameters, rng)

    pattern = Pattern(usul, parameters.tempo, sort_events(events))
    played = apply_groove(groove_model, pattern, parameters.groove, rng)
    return Beat(parameters, groove_model.name, played)


def plain_beat(usul: Usul, tempo: Tempo, bars: int) -> Beat:
    """The bare pattern on the grid: no fillers, variation, fills, trap layer or groove."""
    parameters = BeatParameters(usul.id, tempo, seed=0, density=0, variation=0, groove=0)
    parameters.check_against(usul)
    events = [event for bar in range(bars) for event in anchor_events(usul, bar)]
    groove = StraightGroove()
    pattern = Pattern(usul, tempo, sort_events(events), bars)
    return Beat(parameters, groove.name, apply_groove(groove, pattern, 0, Random(0)))
