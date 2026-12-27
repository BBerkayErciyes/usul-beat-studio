"""Runs the pipeline: pattern, trap layer, groove."""

from random import Random

from usul_worker.beat.groove import GrooveModel, apply_groove
from usul_worker.beat.model import Beat, BeatParameters, Pattern, Usul, sort_events
from usul_worker.beat.pattern import generate_darbuka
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
