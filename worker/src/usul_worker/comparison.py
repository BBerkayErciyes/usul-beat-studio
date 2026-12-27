"""Candidates for the 9/8 pattern, for a blind comparison by a darbuka player.

The sources disagree on counts 3 and 5, see docs/design/phase-1-generator.md. The candidates are made from the
real template in memory. They are not template files, so the generator never offers them.
"""

from dataclasses import dataclass, replace
from itertools import permutations
from random import Random

from usul_worker.beat.chance import pick
from usul_worker.beat.model import Stroke, Usul

OPEN_COUNTS = (3, 5)
LABELS = "ABC"
# Fixed, because files that were already sent must keep their letters when the command runs again.
ORDER_SEED = 20261227


@dataclass(frozen=True, slots=True)
class Candidate:
    description: str
    usul: Usul


def candidates(roman: Usul) -> tuple[Candidate, ...]:
    return (
        Candidate("dum on 3, tek on 5", _with_strokes(roman, Stroke.DUM, Stroke.TEK)),
        Candidate("tek on 3, dum on 5", _with_strokes(roman, Stroke.TEK, Stroke.DUM)),
        Candidate("dum on 3, dum on 5", _with_strokes(roman, Stroke.DUM, Stroke.DUM)),
    )


def blind_candidates(roman: Usul) -> dict[str, Candidate]:
    """The candidates by letter, in a shuffled order that is never the order above."""
    listed = candidates(roman)
    orders = [order for order in permutations(listed) if order != listed]
    return dict(zip(LABELS, pick(Random(ORDER_SEED), orders), strict=True))


def _with_strokes(roman: Usul, *strokes: Stroke) -> Usul:
    steps_per_count = roman.steps // roman.meter[0]
    changed = {
        (count - 1) * steps_per_count: stroke for count, stroke in zip(OPEN_COUNTS, strokes, strict=True)
    }
    if not changed.keys() <= roman.anchor_steps:
        raise ValueError(f"{roman.id} has no anchors on counts {OPEN_COUNTS}")
    return replace(
        roman,
        id=f"candidate-{'-'.join(strokes)}",
        name="Candidate for a comparison, not a template",
        verified_by_musician=False,
        anchors=tuple(
            replace(anchor, stroke=changed.get(anchor.step, anchor.stroke)) for anchor in roman.anchors
        ),
    )
