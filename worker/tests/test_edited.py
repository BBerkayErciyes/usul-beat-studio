"""Songs whose notes a person has changed: the data, its rules, the sound, and the preview of the editor."""

import json
from dataclasses import replace

import numpy as np
import pytest
from job_requests import song_message
from test_contracts import CONTRACTS, load, validator

from usul_worker import editor as editor_module
from usul_worker import song_job
from usul_worker.beat import edited
from usul_worker.beat.choice import song_with
from usul_worker.beat.writing import written_for
from usul_worker.editor import Editor, Preview
from usul_worker.messages import RENDER_REQUESTED, InvalidMessageError, StemsRequest, read_request
from usul_worker.pieces import OneBench
from usul_worker.song_job import RequestError, make_song
from usul_worker.song_render import _pieces_of, gains_of
from usul_worker.style_file import OFFERED, load_style

STYLE = "hard-weight-draft"
RULES = sorted((CONTRACTS / "examples" / RENDER_REQUESTED / "against-rules").glob("*.json"))


def payload(**changes) -> dict:
    return song_message(**({"styleId": STYLE, "bpm": 170, "key": "F#"} | changes))["payload"]


def editor(**changes) -> Editor:
    of = payload(**changes)
    return Editor(load_style(of["styleId"]), of)


def request(song: dict | None = None, **changes):
    message = song_message(**({"styleId": STYLE, "bpm": 170, "key": "F#"} | changes))
    if song is not None:
        message["type"] = RENDER_REQUESTED
        message["payload"]["song"] = song
    return read_request(json.dumps(message).encode())


@pytest.fixture
def two_parts(monkeypatch):
    """The intro, which ends with a swell, and the hook stand for a song: a whole one takes a minute."""
    whole = song_with

    def short(*args, **kwargs):
        song = whole(*args, **kwargs)
        return replace(song, parts=song.parts[:2])

    monkeypatch.setattr(song_job, "song_with", short)
    monkeypatch.setattr(editor_module, "song_with", short)


def test_an_unchanged_loop_has_the_same_bytes():
    style = load_style(STYLE)
    plain = make_song(request(), style)
    opened = editor()
    song = json.loads(opened.open())["song"]
    assert song["song"]["gains"] == {"main": {}, "switch": {}}
    same = make_song(request(song), style)
    assert (same.wav, same.midi, same.loop) == (plain.wav, plain.midi, None)
    # Also with the gains that an edited song is saved with, measured on the same computer.
    song["song"]["gains"], nothing = _gains(style, opened)
    assert nothing is None
    assert make_song(request(song), style).wav == plain.wav

    metadata = json.loads(same.metadata)
    assert list(validator("beat.file.v9").iter_errors(metadata)) == []
    assert metadata["song"]["song"]["parts"] == song["song"]["parts"]
    before = json.loads(plain.metadata)
    assert {**metadata, "format_version": 8} == {**before, "song": metadata["song"]}


def _gains(style, opened):
    measured = []
    for song in (opened._opened.song, opened._opened.loop):
        gains = None if song is None else gains_of(style, song, OneBench())
        measured.append(gains and {"main": gains[False], "switch": gains[True]})
    return measured


def test_an_unchanged_song_has_the_same_bytes_and_so_has_its_loop(two_parts):
    style = load_style(STYLE)
    plain = make_song(request(length="2min", seed=1), style)
    song = json.loads(editor(length="2min", seed=1).open())["song"]
    same = make_song(request(song, length="2min", seed=1), style)
    assert (same.wav, same.loop, same.midi) == (plain.wav, plain.loop, plain.midi)


@pytest.mark.parametrize("style_id", OFFERED)
def test_every_note_survives_the_way_through_json(style_id):
    style = load_style(style_id)
    schema = validator(RENDER_REQUESTED)
    for seed, length in ((1, "2min"), (2, "4min"), (3, "loop")):
        song = song_with(style, seed, length, {})
        loop = None if length == "loop" else song_with(style, seed, "loop", {})
        data = json.loads(json.dumps(edited.write(style, song, loop)))
        back = edited.read(data, style_id, seed)
        for one, other in ((song, back.song), (loop, back.loop)):
            if one is None:
                assert other is None
                continue
            assert one.flat() == other.flat()
            for before, after in zip(one.parts, other.parts, strict=True):
                # The order of the tracks is the order of a sum, which decides its last bit.
                assert list(before.tracks.items()) == list(after.tracks.items())
                assert (before.start_bar, before.entry, before.beat.sounds) == (
                    after.start_bar,
                    after.entry,
                    after.beat.sounds,
                )
        if seed == 3:
            keys = {"bpm": song.beat.bpm, "key": song_job.KEYS[song.beat.tonic], "seed": seed}
            message = song_message(styleId=style_id, **keys) | {"type": RENDER_REQUESTED}
            message["payload"]["song"] = data
            assert list(schema.iter_errors(message)) == []


@pytest.mark.parametrize("path", RULES, ids=lambda path: path.stem)
def test_notes_against_the_rules_are_refused(path):
    assert list(validator(RENDER_REQUESTED).iter_errors(load(path))) == []
    with pytest.raises(InvalidMessageError):
        read_request(path.read_bytes())


def test_too_many_notes_are_refused():
    song = editor().generated
    hats = [[tick, 1, 0, 90, "closed_hat", False, 0.0] for tick in range(edited.MAX_NOTES)]
    song["song"]["parts"][0]["tracks"]["hats"] = hats
    with pytest.raises(edited.EditError, match="more than"):
        edited.read(song, STYLE, 4)


@pytest.mark.parametrize("kind", ["beat.render.requested.v4", "beat.stems.requested.v4"])
def test_the_examples_are_read(kind):
    for path in (CONTRACTS / "examples" / kind / "valid").glob("*.json"):
        read = read_request(path.read_bytes())
        assert isinstance(read, StemsRequest) == ("stems" in kind)
        song = read.song if isinstance(read, StemsRequest) else read
        assert song.edited.song.parts[-1].name == "hook"


def test_notes_that_do_not_fit_the_request_are_refused():
    song = editor().generated
    style = load_style(STYLE)
    for wrong in ({"bpm": 171}, {"key": "G"}, {"length": "2min"}):
        with pytest.raises(RequestError):
            song_job.check(request(song, **wrong), style)
    song_job.check(request(song), style)
    song["song"]["parts"][0]["sounds"]["808"] = "unknown"
    with pytest.raises(RequestError):
        song_job.check(request(song), style)


def test_fewer_hats_do_not_get_louder():
    opened = editor()
    song = opened.generated
    hook = song["song"]["parts"][0]
    before = edited.read(song, STYLE, 4).song
    hook["tracks"]["hats"] = hook["tracks"]["hats"][::4]
    style = load_style(STYLE)
    kept = gains_of(style, replace(before, gains=None), OneBench())
    song["song"]["gains"]["main"] = kept[False]
    after = edited.read(song, STYLE, 4).song
    assert gains_of(style, after, OneBench()) == kept
    # Without them, the rest would be turned up.
    louder = gains_of(style, replace(after, gains=None), OneBench())
    assert louder[False]["hats"] > 1.2 * kept[False]["hats"]


@pytest.mark.parametrize("style_id", ["drill-draft", "dark-atmos-draft"])
def test_the_preview_ducks_as_the_engine_does(style_id):
    """For every track of a part that makes room for the kick. Two bars each, which is enough to see it."""
    style = load_style(style_id)
    song = song_with(style, 3, "2min", {})
    style = written_for(style, 3)
    part = max(song.parts, key=lambda each: len(each.tracks) * ("kick" in each.tracks))
    preview = Preview()
    ducked = 0
    for piece in _pieces_of(style, song, part).values():
        short = replace(
            piece,
            bars=2,
            tail=0,
            notes=tuple(note for note in piece.notes if note.tick < 2 * edited.BAR),
            ducked_by=tuple(note for note in piece.ducked_by if note.tick < 2 * edited.BAR),
        )
        real = short.render()
        assert np.abs(preview.load(short) - real).max() <= 1e-6 * max(np.abs(real).max(), 1)
        ducked += bool(short.ducked_by) and piece.track != "hats"
    assert ducked >= 3


def test_a_new_kick_renders_one_piece_and_an_undo_none(monkeypatch):
    rendered = []
    render = editor_module.Piece.render

    def counted(piece, opened):
        rendered.append(piece.track)
        return render(piece, opened)

    monkeypatch.setattr(editor_module.Piece, "render", counted)
    opened = editor()
    song = json.loads(opened.open())["song"]
    first = opened.part(json.dumps(song), 0)
    assert len(first) == 8 * round(8 * 240 / 170 * 44100)
    assert sorted(rendered) == sorted(song["song"]["parts"][0]["tracks"])
    rendered.clear()
    changed = json.loads(json.dumps(song))
    changed["song"]["parts"][0]["tracks"]["kick"].pop()
    assert opened.part(json.dumps(changed), 0) != first
    assert rendered == ["kick"]
    assert opened.part(json.dumps(song), 0) == first
    assert rendered == ["kick"]
    # The gains need the same pieces.
    assert set(json.loads(opened.gains())[0]["main"]) == set(song["song"]["parts"][0]["tracks"])
    assert rendered == ["kick"]


def test_a_part_is_prepared_piece_by_piece_and_sounds_the_same(monkeypatch):
    opened = editor()
    notes = json.dumps(json.loads(opened.open())["song"])
    at_once = editor().part(notes, 0)
    number = 0
    while opened.prepare(notes, 0, number):
        number += 1
    assert number + 1 == len(json.loads(notes)["song"]["parts"][0]["tracks"])

    def refuse(piece, opened):
        raise AssertionError(f"{piece.track} was not prepared")

    monkeypatch.setattr(editor_module.Piece, "render", refuse)
    assert opened.part(notes, 0) == at_once


def test_single_sounds_for_the_keys():
    opened = editor()
    kick = np.frombuffer(opened.sound(0, "kick", "kick", 0), "<f4").reshape(-1, 2)
    low, high = (np.frombuffer(opened.sound(0, "808", "", pitch), "<f4").reshape(-1, 2) for pitch in (30, 42))
    for sound in (kick, low, high):
        assert 0.05 < np.abs(sound).max() <= 1
        assert 0.05 < len(sound) / 44100 < 3.5
    assert not np.array_equal(low[:1000], high[:1000])


@pytest.mark.parametrize("style_id", OFFERED)
def test_every_track_that_plays_has_a_layer(style_id):
    for seed in range(6):
        song = song_with(load_style(style_id), seed, "2min", {})
        key = song_job.KEYS[song.beat.tonic]
        opened = editor(styleId=style_id, seed=seed, length="2min", bpm=song.beat.bpm, key=key)
        answer = json.loads(opened.open())
        for part, layers in zip(answer["song"]["song"]["parts"], answer["layers"], strict=True):
            known = {row["track"]: row["layer"] for row in layers}
            assert len(known) == len(layers)
            assert set(part["tracks"]) - {*edited.DRUM_TRACKS, "808"} <= set(known)
            assert set(known.values()) <= {"pad", "atmosphere", "melody", "counter", "texture"}
            assert "counter" in known.values()
            if any(row["track"] in part["tracks"] for row in layers if row["layer"] == "melody"):
                assert "melody" in known.values()


@pytest.mark.parametrize(("style_id", "seed"), [("drill-draft", 3), ("dark-atmos-rich-draft", 3)])
def test_changed_notes_of_every_layer_are_rendered_alone(style_id, seed, monkeypatch):
    """Each pitched track of a hook gets a note more. Only its own piece is made again."""
    song = song_with(load_style(style_id), seed, "loop", {})
    opened = editor(styleId=style_id, seed=seed, bpm=song.beat.bpm, key=song_job.KEYS[song.beat.tonic])
    answer = json.loads(opened.open())
    notes = answer["song"]
    first = opened.part(json.dumps(notes), 0)
    rendered = []
    render = editor_module.Piece.render
    monkeypatch.setattr(
        editor_module.Piece,
        "render",
        lambda piece, *opened: rendered.append(piece.track) or render(piece, *opened),
    )
    for row in answer["layers"][0]:
        track = row["track"]
        if row["layer"] not in ("melody", "counter", "pad"):
            continue
        changed = json.loads(json.dumps(notes))
        changed["song"]["parts"][0]["tracks"].setdefault(track, []).append(
            [480, 240, 64, 100, "", False, 0.0]
        )
        rendered.clear()
        assert opened.part(json.dumps(changed), 0) != first
        assert set(rendered) == {track}
        sound = np.frombuffer(opened.sound(0, track, "", 64), "<f4")
        assert 0.01 < np.abs(sound).max() <= 1


def test_what_can_be_added_comes_from_the_style():
    answer = json.loads(editor().open())
    assert answer["song"] == answer["generated"]
    assert 6 in answer["scale"] and len(answer["scale"]) == 7
    assert answer["rolls"] and all(note[0] < 480 for roll in answer["rolls"] for note in roll)
