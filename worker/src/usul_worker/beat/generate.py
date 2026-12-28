"""Runs the pipeline: pattern, trap layer, groove."""

from random import Random

from usul_worker.beat.groove import GrooveModel, StraightGroove, apply_groove
from usul_worker.beat.learned import DrumModel, generate_drums
from usul_worker.beat.model import (
    Beat,
    BeatParameters,
    LearnedDrums,
    ParameterError,
    Pattern,
    Tempo,
    Track,
    Usul,
    sort_events,
)
from usul_worker.beat.pattern import anchor_events, generate_darbuka
from usul_worker.beat.trap import generate_trap, has_trap_layer

# Added to the seed, so the drums do not repeat the choices of the darbuka.
DRUM_SEED = 2**32


def generate_beat(
    usul: Usul,
    parameters: BeatParameters,
    groove_model: GrooveModel,
    learned: tuple[LearnedDrums, DrumModel] | None = None,
) -> Beat:
    """With `learned`, its model writes the drum kit instead of the trap rules."""
    parameters.check_against(usul)
    if learned and not has_trap_layer(usul):
        raise ParameterError(f"{usul.id} has no drum kit")
    rng = Random(parameters.seed)

    events = generate_darbuka(usul, parameters, rng)
    if has_trap_layer(usul):
        events += generate_trap(usul, events, parameters, rng)

    pattern = Pattern(usul, parameters.tempo, sort_events(events))
    played = apply_groove(groove_model, pattern, parameters.groove, rng)
    if not learned:
        return Beat(parameters, groove_model.name, played)

    # The darbuka is taken from the finished trap beat, so it is the same with either drums.
    drums, model = learned
    darbuka = [event for event in played.events if event.track is Track.DARBUKA]
    kit = generate_drums(usul, darbuka, parameters, drums.style, model, Random(DRUM_SEED + parameters.seed))
    pattern = Pattern(usul, parameters.tempo, sort_events(darbuka + kit))
    return Beat(parameters, groove_model.name, pattern, drums=drums)


def plain_beat(usul: Usul, tempo: Tempo, bars: int) -> Beat:
    """The bare pattern on the grid: no fillers, variation, fills, trap layer or groove."""
    parameters = BeatParameters(usul.id, tempo, seed=0, density=0, variation=0, groove=0)
    parameters.check_against(usul)
    events = [event for bar in range(bars) for event in anchor_events(usul, bar)]
    groove = StraightGroove()
    pattern = Pattern(usul, tempo, sort_events(events), bars)
    return Beat(parameters, groove.name, apply_groove(groove, pattern, 0, Random(0)))
