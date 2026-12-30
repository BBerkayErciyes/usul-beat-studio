"""Audio of the rhythm loops and of the full songs of the rap studio.

A part of a song is rendered as a loop that ends in two bars of silence, so that nothing comes back at its
start and its reverb can ring into the next part. The parts are then laid after each other. A part that is
played twice with the same notes is rendered once.
"""

from collections.abc import Iterator, Mapping
from dataclasses import dataclass

import numpy as np

from usul_worker.beat.arrange import Part, Song
from usul_worker.beat.rap import RHYTHM, Beat, generate
from usul_worker.beat.song import Note
from usul_worker.beat.style import Entry, Section, Style
from usul_worker.beat.writing import written_for
from usul_worker.engine import dsp, finish, mix, synth
from usul_worker.engine.dsp import SR
from usul_worker.engine.sounds import sound
from usul_worker.pieces import DUCKED_BY, LANES, PLAYED, TAIL_BARS, Bench, Load, OneBench, Piece, frames

MASTER_LUFS = -10.0  # Of a loop and of the hook of a song. Intro and verse stay quieter.
HEADROOM_DB = -4.0
MOTIFS = ("melody", "brass", "strings", "piano", "chant", "toll", "counter", "pluck", "lead", "second")
MUSIC = ("pad", "atmosphere", "choir", "groan", "growl", "horns", "pulse", "vinyl", "haze", "keys", *MOTIFS)
BREATHING = ("pad", "atmosphere", "choir")
OPENED_HZ, CLOSED_HZ = 9000, 260
# Peaks of the transition sounds against the peak of the hook.
RISER, REVERSE, SWELL, IMPACT, BOOM, CRASH = 0.2, 0.2, 0.24, 0.5, 0.24, 0.22
INNER_CRASH = 0.14  # After a break inside a section.
BREATH_HZ = (900, 3800)


def _kit(beat: Beat) -> Mapping[str, str]:
    main = beat.sounds["snare"]
    return {
        "kick": beat.sounds["kick"],
        "snare": main,
        "clap": main if main.startswith("clap") else "clap-1",
        "closed_hat": beat.sounds["hat"],
        "open_hat": beat.sounds.get("open", "hat-open-modular"),
    }


def _sound_of(track: str, style: Style, beat: Beat, pad: str) -> dict:
    """What a track is played with, as far as the song decides it."""
    if track == "808":
        patch = dict(style.bass_patches[beat.sounds["808"]])
        if "glide" in patch:
            patch["glide_seconds"] = patch.pop("glide")
        return patch
    if track == "pad":
        return {"pad": pad}
    if track in PLAYED:
        return {"instrument": beat.sounds[track]}
    kit = _kit(beat)
    return {lane: kit[lane] for lane in LANES.get(track, ())}


def _piece(
    track: str,
    style: Style,
    beat: Beat,
    pad: str,
    tracks: Mapping[str, tuple[Note, ...]],
    bars: int,
    hall_seconds: float,
    tail: int = TAIL_BARS,
) -> Piece:
    sound_of = tuple(sorted(_sound_of(track, style, beat, pad).items()))
    ducked_by = tuple(tracks.get(DUCKED_BY.get(track, ""), ()))
    return Piece(track, sound_of, tuple(tracks[track]), ducked_by, beat.bpm, bars, hall_seconds, tail)


@dataclass(frozen=True)
class Audio:
    mix: np.ndarray  # Frames x 2, mastered.
    # What is neither drums nor 808, before the master: where a voice would have to fight. Only if asked for.
    backing: np.ndarray | None
    hook: slice  # The frames of the first hook.


def _ramp(length: int, start: int, end: int, first: float, last: float) -> np.ndarray:
    """A frequency that is `first` until `start`, moves evenly in octaves to `last` and stays."""
    part = np.clip((np.arange(length) - start) / max(end - start, 1), 0, 1)
    return first * (last / first) ** part


@dataclass(frozen=True)
class _PartWork:
    """What a process needs to know to add up a part."""

    section: Section
    entry: Entry
    pieces: Mapping[str, Piece]
    gains: Mapping[str, float]
    per_tick: float
    alone: bool  # The backing instead of the sum.
    polished: bool


def _bus(load: Load, part: _PartWork) -> np.ndarray:
    """The sum of a part, or its backing, with what its section and its place in the song do to it."""
    per_tick = part.per_tick
    end = frames(part.section.bars, per_tick)
    length = frames(part.section.bars + TAIL_BARS, per_tick)
    drums, backing = np.zeros((length, 2)), np.zeros((length, 2))
    for track, piece in part.pieces.items():
        audio = load(piece) * part.gains[track]
        if part.section.voice_room and track in MUSIC:
            audio = dsp.filtered(audio, dsp.peak(2200, -6, 0.6)) * dsp.db(-2)
            if track in MOTIFS:  # The answers are meant to be behind the voice.
                audio = dsp.filtered(audio, dsp.low_pass(1800))
        if part.section.breathe_bars and track in BREATHING:
            turns = part.section.bars // part.section.breathe_bars
            phase = 2 * np.pi * turns * np.arange(length) / max(end, 1)
            low, high = BREATH_HZ
            cutoff = low * (high / low) ** ((1 - np.cos(phase)) / 2)
            audio = dsp.swept(audio, cutoff, lambda f: dsp.low_pass(f, 0.9))
        if part.polished and track in finish.TOPS:
            audio = finish.tops(audio)
        (backing if track in MUSIC else drums)[:] += audio
    if part.polished and any(track in MUSIC for track in part.pieces):
        backing = finish.music(backing)

    if part.section.filter:
        first, last = (CLOSED_HZ, OPENED_HZ) if part.section.filter == "opens" else (OPENED_HZ, CLOSED_HZ)
        cutoff = _ramp(length, 0, end, first, last)
        backing = dsp.swept(backing, cutoff, lambda f: dsp.low_pass(f, 0.9))

    bus = backing if part.alone else drums + backing
    if "sweep" in part.entry.end:
        rising = _ramp(length, end - frames(2, per_tick), end, 20, 700)
        bus = dsp.swept(bus, rising, lambda f: dsp.high_pass(f, 0.9))
    if "stop" in part.entry.end:
        beat = frames(0.25, per_tick)
        if part.alone:
            bus[end - beat :] = 0
        else:
            bus = synth.tape_stop(bus, end - beat, beat)
            bus[end:] = 0
    return bus


@dataclass(frozen=True)
class _SwellWork:
    pieces: Mapping[str, Piece]
    gains: Mapping[str, float]
    per_tick: float
    hall_seconds: float


def _swell(load: Load, part: _SwellWork) -> np.ndarray | None:
    """The first notes of the part to come, as their own reverberation played backwards."""
    opening = frames(0.25, part.per_tick)
    first = sum(
        (load(piece)[:opening] * part.gains[track] for track, piece in part.pieces.items() if track in MUSIC),
        start=np.zeros((opening, 2)),
    )
    if not np.abs(first).max():
        return None
    hall = dsp.impulse(part.hall_seconds, predelay=0.0, name="hall")
    tail = dsp.reverb(np.pad(first, ((0, len(hall)), (0, 0))), hall)[: frames(1, part.per_tick)][::-1]
    return tail * dsp.ramps(len(tail), 0.02, 0.01)[:, None] / np.abs(tail).max()


def _transitions(
    style: Style, song: Song, total: int, per_tick: float, reference: float, swells: list
) -> np.ndarray:
    result = np.zeros((total, 2))
    cymbal = sound("crash")
    riser = synth.riser(frames(2, per_tick) / SR, 48 + song.beat.tonic)
    impact = synth.impact(bottom_hz=synth.hz(26 + (song.beat.tonic - 2) % 12))  # In the key, D1 to C#2.
    crash = dsp.filtered_once(cymbal, dsp.low_pass(6000), tail=0.1)
    for part, swell in zip(song.parts, swells, strict=True):
        start = frames(part.start_bar, per_tick)
        end = frames(part.start_bar + part.section.bars, per_tick)
        # A placed sound must not wrap to the other end of the song.
        for name, audio, at, level in (
            ("riser", riser, end - len(riser), RISER),
            ("reverse", cymbal[::-1], end - len(cymbal), REVERSE),
            ("swell", swell, end - (0 if swell is None else len(swell)), SWELL),
        ):
            if name in part.entry.end and audio is not None:
                dsp.add(result, max(at, 0), audio[max(-at, 0) :] * (level * reference))
        for name, audio, level in (
            ("impact", impact, IMPACT),
            ("boom", impact, BOOM),
            ("crash", crash, CRASH),
        ):
            if name in part.entry.start:
                dsp.add(result, start, audio[: total - start] * (level * reference / np.abs(audio).max()))
        for bar in part.section.crash_bars:
            at = start + frames(bar, per_tick)
            dsp.add(result, at, crash[: total - at] * (INNER_CRASH * reference / np.abs(crash).max()))
    hall = dsp.impulse(style.hall_seconds, predelay=0.03, name="hall")
    result = dsp.filtered(result, dsp.high_pass(35))
    return result + 0.2 * dsp.reverb(result, hall, dsp.high_pass(280), dsp.low_pass(7500))


@dataclass(frozen=True)
class _Prepared:
    """The pieces of every part and what a song decides once for all of them."""

    bench: Bench
    pieces: list[dict[str, Piece]]  # One per part.
    gains: dict[bool, dict[str, float]]  # By other_groove, then by track.
    per_tick: float
    total: int  # Frames of the song with its tail.
    polished: bool


def _loudness(load: Load, piece: Piece) -> float:
    return mix.measured(load(piece)[: frames(piece.bars, piece.per_tick)].astype(float))


def _pieces_of(style: Style, song: Song, part: Part) -> dict[str, Piece]:
    hall = style.hall_of(part.beat.colour)
    of = (style, part.beat, song.pad, part.tracks, part.section.bars, hall)
    return {track: _piece(track, *of) for track in part.tracks}


def gains_of(style: Style, song: Song, bench: Bench) -> dict[bool, dict[str, float]]:
    """What a render of the song would use. Renders only the pieces that are measured."""
    style = written_for(style, song.beat.seed)
    return _gains(style, song, [_pieces_of(style, song, part) for part in song.parts], bench)


def _prepared(style: Style, song: Song, bench: Bench | None = None, polished: bool = False) -> _Prepared:
    style = written_for(style, song.beat.seed)
    bench = bench or OneBench()
    per_tick = song.flat().seconds_per_tick
    pieces = [_pieces_of(style, song, part) for part in song.parts]
    bench.prepare(piece for part in pieces for piece in part.values())

    gains = _gains(style, song, pieces, bench)
    return _Prepared(bench, pieces, gains, per_tick, frames(song.bars + TAIL_BARS, per_tick), polished)


def _gains(
    style: Style, song: Song, pieces: list[dict[str, Piece]], bench: Bench
) -> dict[bool, dict[str, float]]:
    """One per instrument, taken from the hook, or from the switch for the sounds that only it has."""
    given = song.gains or {}
    gains: dict[bool, dict[str, float]] = {other: dict(given.get(other, {})) for other in (False, True)}
    measured: dict[tuple[bool, str], tuple[Part, Piece]] = {}
    order = sorted(range(len(song.parts)), key=lambda i: song.parts[i].name not in ("hook", "switch"))
    for index in order:
        part = song.parts[index]
        for track, piece in pieces[index].items():
            if track not in gains[part.section.other_groove]:
                measured.setdefault((part.section.other_groove, track), (part, piece))
    levels = bench.each(_loudness, [piece for _, piece in measured.values()])
    for ((other, track), (part, _)), level in zip(measured.items(), levels, strict=True):
        gains[other][track] = dsp.db(style.level_of(part.beat.groove, part.beat.colour, track) - level)
    return gains


def _laid(song: Song, prepared: _Prepared, track: str | None = None, *, backing: bool = False) -> np.ndarray:
    """The parts after each other: the sum, one instrument alone, or everything but drums and 808."""
    total, per_tick = prepared.total, prepared.per_tick
    result = np.zeros((total, 2))
    parts, work = [], []
    for part, pieces in zip(song.parts, prepared.pieces, strict=True):
        if track is not None:
            if track not in pieces:
                continue
            pieces = {track: pieces[track]}
        parts.append(part)
        gains = prepared.gains[part.section.other_groove]
        work.append(_PartWork(part.section, part.entry, pieces, gains, per_tick, backing, prepared.polished))
    for part, bus in zip(parts, prepared.bench.each(_bus, work), strict=True):
        start = frames(part.start_bar, per_tick)
        length = min(len(bus), total - start)
        result[start : start + length] += bus[:length]
    return result


def _hook(song: Song, per_tick: float) -> slice:
    part = next(part for part in song.parts if part.name == "hook")
    start = frames(part.start_bar, per_tick)
    return slice(start, start + frames(part.section.bars, per_tick))


def _effects(style: Style, song: Song, prepared: _Prepared, reference: float) -> np.ndarray:
    # Only for the parts that end with a swell: the part after them gives its notes.
    leading = [index for index, part in enumerate(song.parts[:-1]) if "swell" in part.entry.end]
    work = [
        _SwellWork(
            prepared.pieces[index + 1],
            prepared.gains[song.parts[index + 1].section.other_groove],
            prepared.per_tick,
            style.hall_seconds,
        )
        for index in leading
    ]
    made = dict(zip(leading, prepared.bench.each(_swell, work), strict=True))
    swells = [made.get(index) for index in range(len(song.parts))]
    return _transitions(style, song, prepared.total, prepared.per_tick, reference, swells)


def _mastered(premix: np.ndarray, hook: slice, polished: bool) -> np.ndarray:
    if not polished:
        return mix.master(premix, mix.drive_for(premix[hook], MASTER_LUFS))
    premix = finish.Finish.of(premix[hook])(premix)
    return mix.master(premix, mix.drive_for(premix[hook], MASTER_LUFS, finish.CORRECTIONS))


def render_song(
    style: Style, song: Song, bench: Bench | None = None, *, backing: bool = False, polished: bool = False
) -> Audio:
    """The backing is for measuring only and takes time of its own."""
    prepared = _prepared(style, song, bench, polished)
    premix = _laid(song, prepared)
    hook = _hook(song, prepared.per_tick)
    reference = float(np.abs(premix[hook]).max())
    premix += _effects(style, song, prepared, reference)
    gain = dsp.db(HEADROOM_DB) / reference
    premix *= gain
    behind = _laid(song, prepared, backing=True) * gain if backing else None
    return Audio(_mastered(premix, hook, polished), behind, hook)


def render_stems(
    style: Style, song: Song, bench: Bench | None = None, *, polished: bool = False
) -> Iterator[tuple[str, np.ndarray]]:
    """Every instrument alone and the transitions, as (name, frames x 2), at the level they have in the song
    before the master. They add up to what the master gets. One at a time, so that a long song fits in memory.
    """
    prepared = _prepared(style, song, bench, polished)
    premix = _laid(song, prepared)
    reference = float(np.abs(premix[_hook(song, prepared.per_tick)]).max())
    del premix
    gain = dsp.db(HEADROOM_DB) / reference
    for track in dict.fromkeys(name for pieces in prepared.pieces for name in pieces):
        yield track, _laid(song, prepared, track) * gain
    effects = _effects(style, song, prepared, reference)
    if np.abs(effects).max():
        yield "transitions", effects * gain


def _wrapped(premix: np.ndarray, length: int) -> np.ndarray:
    """What rings after the end comes back at the start, as when the loop is played again."""
    result = premix[:length].copy()
    tail = premix[length : 2 * length]
    result[: len(tail)] += tail
    return result


def render_hook_loop(
    style: Style, song: Song, bench: Bench | None = None, *, polished: bool = False
) -> np.ndarray:
    """The hook of a song with all its layers, as a loop without a seam. `song` is composed as a loop."""
    prepared = _prepared(style, song, bench, polished)
    premix = _wrapped(_laid(song, prepared), frames(song.bars, prepared.per_tick))
    premix *= dsp.db(HEADROOM_DB) / np.abs(premix).max()
    return _mastered(premix, slice(None), polished)


def render_loop_stems(
    style: Style, song: Song, bench: Bench | None = None, *, polished: bool = False
) -> Iterator[tuple[str, np.ndarray]]:
    """Like render_stems, for a loop."""
    prepared = _prepared(style, song, bench, polished)
    length = frames(song.bars, prepared.per_tick)
    gain = dsp.db(HEADROOM_DB) / np.abs(_wrapped(_laid(song, prepared), length)).max()
    for track in prepared.pieces[0]:
        yield track, _wrapped(_laid(song, prepared, track), length) * gain


def render_loop(style: Style, seed: int) -> np.ndarray:
    """Drums and 808 of the hook alone, one round of the loop."""
    style = written_for(style, seed)
    beat = generate(style, seed)
    tracks = {name: notes for name, notes in beat.tracks.items() if name in RHYTHM and notes}
    stems = [
        mix.at_loudness(
            _piece(track, style, beat, "", tracks, 8, style.hall_seconds, tail=0).render(),
            style.level_of(beat.groove, beat.colour, track),
        )
        for track in tracks
    ]
    premix = np.sum(stems, axis=0)
    premix *= dsp.db(HEADROOM_DB) / np.abs(premix).max()
    return mix.master(premix, mix.drive_for(premix, MASTER_LUFS))
