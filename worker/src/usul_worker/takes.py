"""Which take each hit of a stroke uses. web/src/audio/takes.ts has the same rules."""

from collections.abc import Sequence


def in_turn(layers: Sequence[int], takes: Sequence[int]) -> list[tuple[int, int]]:
    """The rule of kit format 1: every layer uses its takes in turn. `takes` counts them per layer."""
    turns = [0] * len(takes)
    chosen = []
    for layer in layers:
        chosen.append((layer, turns[layer] % takes[layer]))
        turns[layer] += 1
    return chosen


def without_repeats(layers: Sequence[int], recordings: Sequence[Sequence[int]]) -> list[tuple[int, int]]:
    """The rule of kit format 2: in turn, but never the same recording twice in a row.

    This includes the last and the first hit, because the beat is a loop. `layers` has the layer of each hit
    in the order of sounding, `recordings` the number of the recording behind every take of every layer. Two
    layers can share a recording. The result is a layer and a take for each hit.

    Two takes cannot alternate over an odd number of hits. The last hit then borrows a take of another layer.
    A layer with one take, such as the kick, repeats it.
    """
    count = len(layers)
    # Starting at a change of the layer keeps the end of a run away from its beginning.
    first = next((i for i in range(count) if layers[i] != layers[i - 1]), 0)
    turns = [0] * len(recordings)
    chosen = [(0, 0)] * count
    last = opening = None
    for step in range(count):
        hit = (first + step) % count
        layer = layers[hit]
        own = recordings[layer]
        avoided = {last, opening} if step == count - 1 else {last}
        order = [(turns[layer] + skip) % len(own) for skip in range(len(own))]
        options = [(layer, take) for take in order if own[take] not in avoided]
        if not options and len(own) > 1:
            options = [
                (other, take)
                for other, numbers in enumerate(recordings)
                for take, number in enumerate(numbers)
                if number not in avoided
            ]
        chosen[hit] = options[0] if options else (layer, order[0])
        if chosen[hit][0] == layer:
            turns[layer] = chosen[hit][1] + 1
        last = recordings[chosen[hit][0]][chosen[hit][1]]
        if step == 0:
            opening = last
    return chosen
