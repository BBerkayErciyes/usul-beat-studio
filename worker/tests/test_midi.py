from hashlib import sha256
from io import BytesIO

import pytest
from beats import DARBUKA, ROMAN, beats, make_beat
from hypothesis import given, settings
from mido import MidiFile

from usul_worker.beat.model import PPQ, Track
from usul_worker.midi import GM_NOTES, TRACK_NAMES, notes_of, read_notes, write_midi


def read(beat):
    return MidiFile(file=BytesIO(write_midi(beat)))


@settings(deadline=None, max_examples=100)
@given(beats())
def test_reading_the_file_gives_the_events_back(beat):
    notes = read_notes(write_midi(beat))
    assert list(notes) == [TRACK_NAMES[track] for track in beat.pattern.tracks]
    for track in beat.pattern.tracks:
        written = notes[TRACK_NAMES[track]]
        events = [event for event in beat.pattern.events if event.track is track]
        assert [(note.tick, note.note, note.velocity) for note in written] == sorted(
            (event.tick, GM_NOTES[event.stroke], event.velocity) for event in events
        )
        assert written == notes_of(beat.pattern, track)
        assert all(note.duration >= 1 for note in written)


@settings(deadline=None, max_examples=50)
@given(beats())
def test_every_track_is_exactly_8_bars_long(beat):
    file = read(beat)
    assert {sum(message.time for message in track) for track in file.tracks} == {beat.pattern.total_ticks}
    assert file.length == pytest.approx(float(beat.pattern.seconds))


@pytest.mark.parametrize(
    ("usul_id", "bpm", "unit", "meter", "tempo", "seconds"),
    [
        (ROMAN, 120, "quarter", (9, 8), 500_000, 18),
        (ROMAN, 120, "eighth", (9, 8), 1_000_000, 36),
        (DARBUKA, 120, "quarter", (4, 4), 500_000, 16),
    ],
)
def test_header_tempo_and_real_duration(usul_id, bpm, unit, meter, tempo, seconds):
    file = read(make_beat(usul_id, bpm=bpm, unit=unit))
    signature = next(message for message in file.tracks[0] if message.type == "time_signature")
    assert (file.type, file.ticks_per_beat) == (1, PPQ)
    assert (signature.numerator, signature.denominator) == meter
    assert next(message for message in file.tracks[0] if message.type == "set_tempo").tempo == tempo
    assert file.length == pytest.approx(seconds)


def test_tracks_are_named_and_use_the_percussion_channel():
    file = read(make_beat(DARBUKA))
    assert [track.name for track in file.tracks] == ["usul-beat-studio", "Darbuka", "Trap Drums"]
    assert {message.channel for track in file.tracks for message in track if not message.is_meta} == {9}
    assert [track.name for track in read(make_beat(ROMAN)).tracks] == ["usul-beat-studio", "Darbuka"]


def test_darbuka_uses_the_conga_notes():
    notes = {note.note for note in notes_of(make_beat(density=1).pattern, Track.DARBUKA)}
    assert notes == {62, 63, 64}


@pytest.mark.parametrize(
    ("usul_id", "expected"),
    [
        (ROMAN, "9eef33a124eff8f8cbd37c50def9fbe0bff1c80d9a8b39dee164504dc086ce11"),
        (DARBUKA, "a46594bd4c29bc101f243934f96f8e3afb71f6bac2643a766b9243be2a6ce482"),
    ],
)
def test_rule_v1_output_is_frozen(usul_id, expected):
    """If this fails, the rules or a template changed. After the release of rule-v1 this needs rule-v2."""
    assert sha256(write_midi(make_beat(usul_id, seed=42))).hexdigest() == expected
