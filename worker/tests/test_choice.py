"""A choice for a layer changes that layer and nothing else."""

from functools import cache

import pytest

from usul_worker.beat.arrange import compose
from usul_worker.beat.choice import LAYERS, song_with, with_choices
from usul_worker.engine.instruments import drum
from usul_worker.pieces import OneBench, Piece
from usul_worker.song_midi import write_midi
from usul_worker.song_render import _prepared, render_hook_loop
from usul_worker.style_file import OFFERED, load_style

STYLES = {style_id: load_style(style_id) for style_id in OFFERED}
CHOICES = [
    pytest.param(style_id, layer, sound, id=f"{style_id}-{layer}-{sound}")
    for style_id, style in STYLES.items()
    for layer in LAYERS
    for sound in ("off", *style.choices[layer])
]


@cache
def song_of(style_id, seed):
    song = compose(STYLES[style_id], seed)
    assert write_midi(song.flat())
    return song


def pieces_of(style, song) -> dict[str, set[Piece]]:
    class Listing(OneBench):
        def prepare(self, pieces):
            self.asked = list(pieces)

        def each(self, function, items):
            return [0.0 for _ in items]

    bench = Listing()
    _prepared(style, song, bench)
    result = {}
    for piece in bench.asked:
        result.setdefault(piece.track, set()).add(piece)
    return result


def test_auto_is_the_song_of_the_seed():
    style = STYLES["hard-weight-draft"]
    song = compose(style, 3)
    assert with_choices(song, style, {}) is song
    assert with_choices(song, style, dict.fromkeys(LAYERS, "auto")) is song


@pytest.mark.parametrize(("style_id", "layer", "sound"), CHOICES)
def test_every_choice_makes_a_song_and_leaves_the_other_layers(style_id, layer, sound):
    style = STYLES[style_id]
    for seed in (1, 2, 3):
        before = song_of(style_id, seed)
        after = with_choices(before, style, {layer: sound})
        # The file has the notes only, so another drum sound does not change it.
        if [part.tracks for part in after.parts] != [part.tracks for part in before.parts]:
            assert write_midi(after.flat())
        assert [part.start_bar for part in after.parts] == [part.start_bar for part in before.parts]
        for old, new in zip(before.parts, after.parts, strict=True):
            assert all(0 <= note.tick < new.section.bars * 1920 for n in new.tracks.values() for note in n)
            others = {"kick", "snare", "hats", "808"} - {layer}
            assert {name: old.tracks.get(name) for name in others} == {n: new.tracks.get(n) for n in others}


@pytest.mark.parametrize(
    ("layer", "sound", "rendered"),
    [("snare", "snare-dry", {"snare"}), ("pad", "pad-choir", {"pad"}), ("counter", "glass", {"counter"})],
)
def test_only_the_changed_layer_is_rendered_again(layer, sound, rendered):
    style = STYLES["dark-atmos-draft"]
    song = next(s for s in (compose(style, seed) for seed in range(1, 20)) if s.pad == "pad-warm")
    before = pieces_of(style, song)
    after = pieces_of(style, with_choices(song, style, {layer: sound}))
    assert {track for track in after if not after[track] <= before.get(track, set())} == rendered


def test_the_loop_is_the_hook_of_the_song():
    """So the song does not render again what its loop has rendered, but for the fill that ends the hook."""
    style = STYLES["dark-atmos-draft"]
    loop = pieces_of(style, compose(style, 3, "loop"))
    song = pieces_of(style, compose(style, 3))
    assert {track for track in loop if not loop[track] <= song[track]} <= {"snare", "hats"}


def test_what_cannot_be_chosen():
    style = STYLES["hard-weight-draft"]
    song = compose(style, 1, "loop")
    with pytest.raises(ValueError, match="no sound pluck"):
        with_choices(song, style, {"808": "pluck"})
    with pytest.raises(ValueError, match="no layer rhythm"):
        with_choices(song, style, {"rhythm": "club"})
    with pytest.raises(ValueError, match="no rhythm off"):
        song_with(style, 1, "loop", {"rhythm": "off"})
    with pytest.raises(ValueError, match="nothing is left"):
        with_choices(song, style, dict.fromkeys(LAYERS, "off"))


def test_every_offered_drum_exists():
    for style in STYLES.values():
        for layer in ("kick", "snare", "hats"):
            assert all(drum(sound) is not None for sound in style.choices[layer])


def test_a_loop_with_every_written_layer_can_be_heard():
    style = STYLES["hard-weight-draft"]
    chosen = {"pad": "pad-warm", "atmosphere": "growl", "melody": "bell"}
    chosen |= {"counter": "pluck", "texture": "vinyl"}
    song = with_choices(compose(style, 1, "loop"), style, chosen)
    assert {"pad", "growl", "melody", "pluck", "vinyl"} <= set(song.parts[0].tracks)
    audio = render_hook_loop(style, song)
    assert 0.5 < abs(audio).max() <= 1
