"""Edited beats: rules for the events, sound controls, and the kit for the browser."""

import json
from dataclasses import replace

import numpy as np
import pytest
from beats import DARBUKA, ROMAN, USULS, beats, make_beat
from hypothesis import given, settings
from job_requests import render_body, render_message
from jsonschema import Draft202012Validator

from usul_worker.beat.edit import MAX_EVENTS, edited_beat, track_of
from usul_worker.beat.model import Mix, NoteEvent, ParameterError, Role, Stroke, StrokeMix, Track
from usul_worker.export import encode_beat
from usul_worker.kit_bundle import bundle
from usul_worker.messages import SCHEMA_DIR, InvalidMessageError, read_request
from usul_worker.midi import read_notes, write_midi
from usul_worker.pitch import tuned
from usul_worker.sampler import Sampler
from usul_worker.wav import decode_wav

PARENT = "3f0c2b7e-6d0f-4c7a-9b53-0f6f0f1c2a11"


def edit(beat, events=None, mix=None):
    events = list(beat.pattern.events) if events is None else events
    return edited_beat(beat.pattern.usul, beat.parameters, beat.groove_model, events, mix or Mix(), PARENT)


def hit(grid_tick, stroke=Stroke.TEK, velocity=100, offset=0):
    return NoteEvent(grid_tick, track_of(stroke), stroke, Role.USER, velocity, offset)


@pytest.mark.parametrize("usul_id", USULS)
@pytest.mark.parametrize("groove", [0, 1])
def test_unchanged_edit_gives_the_same_bytes(usul_id, groove, kit):
    beat = make_beat(usul_id, seed=5, density=1, groove=groove)
    request = read_request(render_body(beat))
    again = edited_beat(
        USULS[usul_id],
        request.parameters(),
        "rule-based",
        list(reversed(request.edit.events)),
        request.edit.mix,
        PARENT,
    )
    original, saved = encode_beat(beat, Sampler(kit)), encode_beat(again, Sampler(kit))
    assert saved.midi == original.midi
    assert saved.wav == original.wav
    before, after = json.loads(original.metadata), json.loads(saved.metadata)
    assert after.pop("edit") == {"parent_job_id": PARENT}
    assert before.pop("edit") is None
    assert before == after


@settings(max_examples=60, deadline=None)
@given(beats())
def test_every_generated_beat_can_be_edited(beat):
    assert write_midi(edit(beat)) == write_midi(beat)


@pytest.mark.parametrize("usul_id", USULS)
def test_metadata_follows_its_schema(usul_id, kit):
    schema = json.loads((SCHEMA_DIR / "beat.file.v3.schema.json").read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    mix = Mix(-1.5, ((Stroke.DUM, StrokeMix(3, 1, False)), (Stroke.TEK, StrokeMix(muted=True))))
    beat = make_beat(usul_id)
    for version in (beat, edit(beat, mix=mix)):
        metadata = json.loads(encode_beat(version, Sampler(kit)).metadata)
        assert list(Draft202012Validator(schema).iter_errors(metadata)) == []
    assert "tek" in {event["stroke"] for event in metadata["events"]}
    assert "tek" not in metadata["midi"]["notes"]


@pytest.mark.parametrize(
    ("events", "text"),
    [
        ([], "1 to 1024 events"),
        ([hit(0), hit(0, velocity=5)], "twice at the same grid place"),
        ([hit(120, offset=40), hit(160, offset=-1)], "ticks apart"),
        ([hit(0, offset=-1), hit(17260, offset=19)], "ticks apart"),
        ([hit(17280)], "no place at tick 17280"),
        ([hit(-20)], "no place at tick -20"),
        ([hit(130)], "no place at tick 130"),
        ([hit(120, offset=60)], "offset 60"),
        ([hit(120, velocity=0)], "velocity 0"),
        ([hit(120, velocity=128)], "velocity 128"),
        ([hit(0, Stroke.KICK)], "has no kick"),
        ([hit(20 * (i % 864), list(Stroke)[i // 864]) for i in range(MAX_EVENTS + 1)], "1 to 1024 events"),
    ],
)
def test_events_outside_the_rules_are_refused(events, text):
    with pytest.raises(ParameterError, match=text):
        edit(make_beat(ROMAN), events)


def test_a_beat_needs_something_to_hear():
    with pytest.raises(ParameterError, match="muted"):
        edit(make_beat(ROMAN), [hit(0)], Mix(strokes=((Stroke.TEK, StrokeMix(muted=True)),)))


def test_hit_before_the_loop_ends_sounds_there(kit):
    beat = edit(make_beat(ROMAN), [hit(0, offset=-30), hit(9000, Stroke.DUM)])
    assert [note.tick for note in read_notes(write_midi(beat))["Darbuka"]] == [9000, 17250]
    later = edit(make_beat(ROMAN), [hit(17240, offset=10), hit(9000, Stroke.DUM)])
    assert np.array_equal(Sampler(kit).render(beat), Sampler(kit).render(later))


def test_muted_strokes_are_in_neither_file(kit):
    beat = make_beat(DARBUKA)
    mix = Mix(strokes=tuple((s, StrokeMix(muted=True)) for s in (Stroke.DUM, Stroke.TEK, Stroke.KA)))
    muted = edit(beat, mix=mix)
    without = edit(beat, [e for e in beat.pattern.events if e.track is Track.TRAP])
    assert write_midi(muted) == write_midi(without)
    assert "Darbuka" not in read_notes(write_midi(muted))
    assert np.array_equal(Sampler(kit).render(muted), Sampler(kit).render(without))


def test_volume_changes_the_level_between_strokes(kit):
    """Two hits far from each other. The peak of the file is fixed, so only their ratio can be heard."""
    events = [hit(0, Stroke.DUM), hit(8640, Stroke.TEK)]
    mix = Mix(strokes=((Stroke.TEK, StrokeMix(gain_db=-12)),))
    ratios = []
    for controls in (Mix(), mix):
        audio = np.abs(Sampler(kit).render(edit(make_beat(ROMAN), events, controls))).max(axis=1)
        half = len(audio) // 2
        ratios.append(audio[half : half + 8000].max() / audio[:8000].max())
    assert 20 * np.log10(ratios[1] / ratios[0]) == pytest.approx(-12, abs=0.05)


@pytest.mark.parametrize("semitones", [-6, -0.5, 0.5, 6])
def test_tuning_moves_the_pitch_and_the_length(semitones):
    seconds = np.arange(22050) / 44100
    tone = np.repeat(np.sin(2 * np.pi * 440 * seconds)[:, None], 2, axis=1)
    result = tuned(tone, semitones)
    ratio = 2 ** (semitones / 12)
    assert len(result) == pytest.approx(len(tone) / ratio, abs=2)
    expected = np.sin(2 * np.pi * 440 * ratio * np.arange(len(result)) / 44100)
    # The first and last samples have no neighbour on one side.
    assert np.abs(result[4:-4, 0] - expected[4:-4]).max() < 0.001


def test_neutral_tuning_does_not_touch_the_sound():
    sound = np.ones((10, 2))
    assert tuned(sound, 0) is sound


def test_darbuka_strokes_share_one_tuning():
    mix = Mix(-2, ((Stroke.DUM, StrokeMix(semitones=0.5)), (Stroke.KICK, StrokeMix(semitones=1))))
    assert [mix.semitones(s) for s in (Stroke.DUM, Stroke.KA, Stroke.KICK, Stroke.CLAP)] == [-1.5, -2, 1, 0]


@pytest.mark.parametrize(
    "mix",
    [
        {"darbuka_semitones": 6.5},
        {"darbuka_semitones": 0.25},
        {"strokes": ((Stroke.DUM, StrokeMix(gain_db=7)),)},
        {"strokes": ((Stroke.DUM, StrokeMix()), (Stroke.DUM, StrokeMix()))},
    ],
)
def test_mix_outside_the_limits_is_refused(mix):
    with pytest.raises(ParameterError):
        Mix(**mix)


def test_message_with_a_double_stroke_in_the_mix_is_refused():
    control = {"stroke": "dum", "gainDb": 0, "semitones": 0, "muted": False}
    message = render_message(make_beat(), {"darbukaSemitones": 0, "strokes": [control, control]})
    with pytest.raises(InvalidMessageError, match="twice"):
        read_request(json.dumps(message).encode())


def test_kit_bundle_has_the_takes_of_the_sampler(kit):
    files = bundle(kit)
    description, audio = json.loads(files.description), decode_wav(files.wav)
    assert description["sha256"] == kit.sha256
    assert description["frames"] == len(audio)
    assert set(description["sounds"]) == {stroke.value for stroke in kit.sounds}
    for stroke, sound in kit.sounds.items():
        entry = description["sounds"][stroke.value]
        assert (entry["gain_db"], entry["pan"]) == (sound.gain_db, sound.pan)
        for layer, layer_entry in zip(sound.layers, entry["layers"], strict=True):
            assert layer_entry["max_velocity"] == layer.max_velocity
            for take, place in zip(layer.takes, layer_entry["takes"], strict=True):
                stored = audio[place["start"] : place["start"] + place["frames"]]
                assert np.abs(stored - take).max() < 1e-6


def test_role_user_never_comes_from_the_generator():
    assert Role.USER not in {event.role for event in make_beat(DARBUKA, density=1).pattern.events}
    assert replace(hit(0), role=Role.USER).role == "user"
