"""The trap layer must leave room for the darbuka."""

from beats import DARBUKA, ROMAN, beats, make_beat
from hypothesis import given, settings

from usul_worker.beat.model import BARS, Role, Stroke, Track

BAR = 1920
STEP = 120
HATS = (Stroke.CLOSED_HAT, Stroke.OPEN_HAT)


def split(beat):
    darbuka = [event for event in beat.pattern.events if event.track is Track.DARBUKA]
    trap = [event for event in beat.pattern.events if event.track is Track.TRAP]
    return darbuka, trap


def test_roman_has_no_trap_layer():
    assert make_beat(ROMAN).pattern.tracks == (Track.DARBUKA,)


@settings(deadline=None, max_examples=200)
@given(beats(usul_ids=(DARBUKA,)))
def test_backbone_is_in_every_bar(beat):
    _, trap = split(beat)
    anchors = [(event.tick, event.stroke) for event in trap if event.role is Role.ANCHOR]
    backbeat = anchors[1][1]
    assert backbeat in (Stroke.SNARE, Stroke.CLAP)
    assert anchors == [
        item for bar in range(BARS) for item in ((bar * BAR, Stroke.KICK), (bar * BAR + 960, backbeat))
    ]


@settings(deadline=None, max_examples=200)
@given(beats(usul_ids=(DARBUKA,)))
def test_trap_leaves_room(beat):
    darbuka, trap = split(beat)
    used_steps = {event.grid_tick // STEP for event in darbuka}
    fills = {(3, step) for step in range(12, 16)} | {(7, step) for step in range(8, 16)}
    quietest_anchor = min(event.velocity for event in darbuka if event.role is Role.ANCHOR)

    rolls = [event for event in trap if event.role is Role.FILL]
    assert rolls
    for event in trap:
        bar, tick = divmod(event.grid_tick, BAR)
        if event.role is not Role.ANCHOR:
            assert (bar, tick // STEP) not in fills
        if event.role is Role.FILL or (event.stroke is Stroke.KICK and event.role is Role.OPTIONAL):
            assert event.grid_tick // STEP not in used_steps
        if event.stroke in HATS:
            assert event.velocity < quietest_anchor
        assert event.offset == 0


@settings(deadline=None, max_examples=200)
@given(beats(usul_ids=(DARBUKA,)))
def test_no_sound_is_doubled(beat):
    _, trap = split(beat)
    hits = [(event.grid_tick, "hat" if event.stroke in HATS else event.stroke) for event in trap]
    assert len(hits) == len(set(hits))
