"""Everything that decides how an approved loop or song sounds, as digests. See test_approved.py."""

import hashlib
from dataclasses import replace

from usul_worker.beat.arrange import Song, compose
from usul_worker.beat.rap import RHYTHM, generate
from usul_worker.beat.style import Style


def _digest(value: object) -> str:
    return hashlib.sha256(repr(value).encode()).hexdigest()[:20]


def _notes(tracks) -> list:
    return [
        (
            name,
            [
                (n.tick, n.length, n.pitch, n.velocity, n.lane, n.slide, round(n.tune, 6))
                for n in sorted(notes)
            ],
        )
        for name, notes in sorted(tracks.items())
        if notes
    ]


def _sound(style: Style, beat, tracks, hall: float) -> tuple:
    patch = sorted(style.bass_patches[beat.sounds["808"]].items())
    levels = sorted(
        (name, style.level_of(beat.groove, beat.colour, name)) for name, notes in tracks.items() if notes
    )
    return (beat.bpm, sorted(beat.sounds.items()), patch, levels, hall)


def song_of(style: Style, seed: int) -> Song:
    return compose(style, seed)


def digest_of_loop(style: Style, seed: int) -> str:
    beat = generate(style, seed)
    tracks = {name: notes for name, notes in beat.tracks.items() if name in RHYTHM}
    return _digest((_notes(tracks), _sound(style, beat, tracks, style.hall_seconds)))


def digest_of_song(style: Style, song: Song, without: tuple[str, ...] = ()) -> list[list[str]]:
    """(section, digest) of every part, in order. `without` names tracks that may change."""
    result = []
    for part in song.parts:
        part = replace(
            part, tracks={name: notes for name, notes in part.tracks.items() if name not in without}
        )
        what = (
            _notes(part.tracks),
            _sound(style, part.beat, part.tracks, style.hall_of(part.beat.colour)),
            part.start_bar,
            part.section.bars,
            part.section.voice_room,
            part.section.filter,
            part.entry.start,
            part.entry.end,
            song.pad if "pad" in part.tracks else "",
            *([part.section.crash_bars] if part.section.crash_bars else []),
        )
        result.append([part.name, _digest(what)])
    return result
