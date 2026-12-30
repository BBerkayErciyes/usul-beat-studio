"""A song as data: every part with every note, so that a person can change it. Standard library only.

What compose() and the choices have made is written out whole, see docs/design/editor.md. An edited song
needs the generator no more: it is read back into a `Song`, and the renderer treats it like any other. Loudness
follows the notes when a song is generated. For an edited one the gains of the original are kept, so that fewer
hats do not get louder.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from usul_worker.beat.arrange import Part, Song
from usul_worker.beat.rap import Beat
from usul_worker.beat.song import BAR, Note
from usul_worker.beat.style import Entry, Section, Style

FORMAT = 1
DRUM_TRACKS = ("kick", "snare", "hats", "percussion")
MAX_NOTES = 10_000
MAX_TUNE = 24


class EditError(ValueError):
    """The notes break a rule. The text names the place."""


@dataclass(frozen=True)
class Edited:
    """What is rendered: the song and the loop next to it, which a loop does not have."""

    song: Song
    loop: Song | None
    data: Mapping[str, Any]  # What it was read from.


def write(style: Style, song: Song, loop: Song | None) -> dict:
    """Without gains, unless the songs have them: an unchanged song is measured as it always was."""
    beat = song.beat
    return {
        "formatVersion": FORMAT,
        "beat": {
            "bpm": beat.bpm,
            "tonic": beat.tonic,
            "mode": beat.mode,
            "groove": beat.groove,
            "sounds": dict(beat.sounds),
        },
        "pad": song.pad,
        "song": _written(style, song),
        "loop": None if loop is None else _written(style, loop),
    }


def _written(style: Style, song: Song) -> dict:
    gains = song.gains or {}
    return {
        "gains": {"main": dict(gains.get(False, {})), "switch": dict(gains.get(True, {}))},
        "parts": [_part(style, part) for part in song.parts],
    }


def _part(style: Style, part: Part) -> dict:
    section, groove = part.section, style.grooves[part.beat.groove]
    return {
        "name": part.name,
        "bars": section.bars,
        "start": list(part.entry.start),
        "end": list(part.entry.end),
        "voiceRoom": section.voice_room,
        "filter": section.filter,
        "breatheBars": section.breathe_bars,
        "crashBars": list(section.crash_bars),
        "switched": section.other_groove,
        "groove": part.beat.groove,
        "colour": part.beat.colour,
        "sounds": dict(part.beat.sounds),
        # Where this part plays its steps, for the notes that are added.
        "swing": groove.swing,
        "late": dict(groove.late),
        "tracks": {
            track: [[n.tick, n.length, n.pitch, n.velocity, n.lane, n.slide, n.tune] for n in notes]
            for track, notes in part.tracks.items()
        },
    }


def read(data: Mapping[str, Any], style_id: str, seed: int) -> Edited:
    """The opposite of write(). `data` has the form of its schema, the rules are checked here."""
    song = _read(data, data["song"], style_id, seed)
    loop = None if data["loop"] is None else _read(data, data["loop"], style_id, seed)
    count = 0
    for each in (song, loop) if loop else (song,):
        for number, part in enumerate(each.parts):
            _check(part, f"{'song' if each is song else 'loop'} part {number + 1}")
            count += sum(len(notes) for notes in part.tracks.values())
        hook = next((part for part in each.parts if part.name == "hook"), None)
        if hook is None or not any(hook.tracks.values()):
            raise EditError("the hook has nothing to play")
    if count > MAX_NOTES:
        raise EditError(f"more than {MAX_NOTES} notes")
    return Edited(song, loop, data)


def _read(data: Mapping[str, Any], of: Mapping[str, Any], style_id: str, seed: int) -> Song:
    beat = data["beat"]

    def beat_of(groove: str, colour: str, sounds: Mapping[str, str]) -> Beat:
        return Beat(
            style_id, seed, groove, beat["bpm"], beat["tonic"], beat["mode"], dict(sounds), {}, colour
        )

    parts, start = [], 0
    for each in of["parts"]:
        # A track without notes is a track that does not play, as in a generated song.
        tracks = {
            name: tuple(Note(*note) for note in notes) for name, notes in each["tracks"].items() if notes
        }
        section = Section(
            bars=each["bars"],
            tracks=tuple(tracks),
            voice_room=each["voiceRoom"],
            filter=each["filter"],
            breathe_bars=each["breatheBars"],
            crash_bars=tuple(each["crashBars"]),
            other_groove=each["switched"],
        )
        entry = Entry(each["name"], tuple(each["start"]), tuple(each["end"]))
        own = beat_of(each["groove"], each["colour"], each["sounds"])
        parts.append(Part(each["name"], section, entry, start, own, tracks))
        start += each["bars"]
    first = next((part for part in of["parts"] if part["name"] == "hook"), of["parts"][0])
    gains = {False: dict(of["gains"]["main"]), True: dict(of["gains"]["switch"])}
    whole = beat_of(beat["groove"], first["colour"], beat["sounds"])
    return Song(whole, data["pad"], 0, tuple(parts), gains)


def _check(part: Part, where: str) -> None:
    total = part.section.bars * BAR
    for track, notes in part.tracks.items():
        for note in notes:
            if not 0 <= note.tick < total:
                raise EditError(f"{where}, {track}: a note outside of the part")
            if note.slide and track != "808":
                raise EditError(f"{where}, {track}: only the 808 can slide")
            if (track in DRUM_TRACKS) != bool(note.lane):
                raise EditError(f"{where}, {track}: a drum has a lane, and nothing else has")
    end = None
    for note in part.tracks.get("808", ()):
        if end is not None and note.tick < end:
            raise EditError(f"{where}, 808: two notes at the same time")
        if note.slide and note.tick != end:
            raise EditError(f"{where}, 808: a slide needs a note that ends where it starts")
        end = note.tick + note.length
