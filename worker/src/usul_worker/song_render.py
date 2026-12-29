"""Audio of the rhythm loops and of the full songs of the rap studio.

A part of a song is rendered as a loop that ends in two bars of silence, so that nothing comes back at its
start and its reverb can ring into the next part. The parts are then laid after each other. A part that is
played twice with the same notes is rendered once.
"""

from collections.abc import Mapping
from dataclasses import dataclass

import numpy as np

from usul_worker.beat.arrange import Part, Song
from usul_worker.beat.rap import RHYTHM, Beat, generate
from usul_worker.beat.song import BAR, Loop
from usul_worker.beat.style import Style
from usul_worker.engine import dsp, layers, mix, synth
from usul_worker.engine.dsp import SR
from usul_worker.engine.layers import Layer, Studio
from usul_worker.engine.sounds import sound

TAIL_BARS = 2
MASTER_LUFS = -10.0  # Of a loop and of the hook of a song. Intro and verse stay quieter.
HEADROOM_DB = -4.0
MOTIFS = ("melody", "brass", "strings", "piano", "chant", "toll")
MUSIC = ("pad", "atmosphere", "choir", "groan", "growl", "horns", "pulse", *MOTIFS)
BREATHING = ("pad", "atmosphere", "choir")
PADS = {"pad-warm": layers.warm_pad, "pad-choir": layers.choir_pad}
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
        "open_hat": "hat-open-modular",
    }


def _layer(track: str, style: Style, beat: Beat, pad: str) -> Layer:
    kit = _kit(beat)
    if track == "808":
        patch = dict(style.bass_patches[beat.sounds["808"]])
        if "glide" in patch:
            patch["glide_seconds"] = patch.pop("glide")
        return layers.bass(**patch)
    return {
        "kick": layers.kick(kit),
        "snare": layers.snare(kit),
        "hats": layers.hats(kit),
        "percussion": layers.percussion(kit),
        "pad": PADS.get(pad, layers.warm_pad),
        "atmosphere": layers.drone,
        "melody": layers.bell_melody,
        "brass": layers.brass_motif,
        "groan": layers.metal_groan,
        "strings": layers.string_motif,
        "growl": layers.low_growl,
        "piano": layers.dark_piano,
        "choir": layers.dark_choir,
        "horns": layers.slow_horns,
        "pulse": layers.string_pulse,
        "chant": layers.choir_chant,
        "toll": layers.low_toll,
    }[track]


@dataclass(frozen=True)
class Audio:
    mix: np.ndarray  # Frames x 2, mastered.
    # What is neither drums nor 808, before the master: where a voice would have to fight.
    backing: np.ndarray
    hook: slice  # The frames of the first hook.


def _frames(bars: float, per_tick: float) -> int:
    return round(bars * BAR * per_tick * SR)


def _raw_stems(style: Style, song: Song, part: Part) -> dict[str, np.ndarray]:
    loop = Loop(
        part.name,
        part.name,
        part.beat.bpm,
        part.section.bars + TAIL_BARS,
        part.tracks,
    )
    studio = Studio(loop, style.hall_of(style.grooves[part.beat.groove].colour))
    stems = {}
    for track in part.tracks:
        stem = _layer(track, style, part.beat, song.pad)(studio)
        if track == "atmosphere":  # The drone knows no note lengths: end it with the part.
            end = _frames(part.section.bars, studio.per_tick)
            gain = np.zeros(len(stem))
            gain[:end] = dsp.ramps(end, 0.02, 0.4)
            stem = stem * gain[:, None]
        stems[track] = stem.astype(np.float32)
    return stems


def _ramp(length: int, start: int, end: int, first: float, last: float) -> np.ndarray:
    """A frequency that is `first` until `start`, moves evenly in octaves to `last` and stays."""
    part = np.clip((np.arange(length) - start) / max(end - start, 1), 0, 1)
    return first * (last / first) ** part


def _bus(part: Part, stems: Mapping[str, np.ndarray], gains: Mapping[str, float], per_tick: float):
    """The sum of a part with what its section and its place in the song do to it, and the backing alone."""
    end = _frames(part.section.bars, per_tick)
    length = next(iter(stems.values())).shape[0]
    drums, backing = np.zeros((length, 2)), np.zeros((length, 2))
    for track, stem in stems.items():
        audio = stem * gains[track]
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
        (backing if track in MUSIC else drums)[:] += audio

    if part.section.filter:
        first, last = (CLOSED_HZ, OPENED_HZ) if part.section.filter == "opens" else (OPENED_HZ, CLOSED_HZ)
        cutoff = _ramp(length, 0, end, first, last)
        backing = dsp.swept(backing, cutoff, lambda f: dsp.low_pass(f, 0.9))

    bus = drums + backing
    if "sweep" in part.entry.end:
        rising = _ramp(length, end - _frames(2, per_tick), end, 20, 700)
        bus = dsp.swept(bus, rising, lambda f: dsp.high_pass(f, 0.9))
        backing = dsp.swept(backing, rising, lambda f: dsp.high_pass(f, 0.9))
    if "stop" in part.entry.end:
        beat = _frames(0.25, per_tick)
        bus = synth.tape_stop(bus, end - beat, beat)
        bus[end:] = 0
        backing[end - beat :] = 0
    return bus, backing


def _swell(style: Style, stems: Mapping[str, np.ndarray], gains: Mapping[str, float], per_tick: float):
    """The first notes of the part to come, as their own reverberation played backwards."""
    opening = _frames(0.25, per_tick)
    first = sum(
        (stem[:opening] * gains[track] for track, stem in stems.items() if track in MUSIC),
        start=np.zeros((opening, 2)),
    )
    if not np.abs(first).max():
        return None
    hall = dsp.impulse(style.hall_seconds, predelay=0.0, name="hall")
    tail = dsp.reverb(np.pad(first, ((0, len(hall)), (0, 0))), hall)[: _frames(1, per_tick)][::-1]
    return tail * dsp.ramps(len(tail), 0.02, 0.01)[:, None] / np.abs(tail).max()


def _transitions(
    style: Style, song: Song, total: int, per_tick: float, reference: float, swells: list
) -> np.ndarray:
    result = np.zeros((total, 2))
    cymbal = sound("crash")
    riser = synth.riser(_frames(2, per_tick) / SR, 48 + song.beat.tonic)
    impact = synth.impact(bottom_hz=synth.hz(26 + (song.beat.tonic - 2) % 12))  # In the key, D1 to C#2.
    crash = dsp.filtered_once(cymbal, dsp.low_pass(6000), tail=0.1)
    for part, swell in zip(song.parts, swells, strict=True):
        start = _frames(part.start_bar, per_tick)
        end = _frames(part.start_bar + part.section.bars, per_tick)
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
            at = start + _frames(bar, per_tick)
            dsp.add(result, at, crash[: total - at] * (INNER_CRASH * reference / np.abs(crash).max()))
    hall = dsp.impulse(style.hall_seconds, predelay=0.03, name="hall")
    result = dsp.filtered(result, dsp.high_pass(35))
    return result + 0.2 * dsp.reverb(result, hall, dsp.high_pass(280), dsp.low_pass(7500))


@dataclass(frozen=True)
class _Prepared:
    """The stems of every part and what a song decides once for all of them."""

    raw: list[dict[str, np.ndarray]]  # One per part, with its tail.
    gains: dict[bool, dict[str, float]]  # By other_groove, then by track.
    per_tick: float
    total: int  # Frames of the song with its tail.


def _prepared(style: Style, song: Song) -> _Prepared:
    per_tick = song.flat().seconds_per_tick
    cache: dict[tuple, dict[str, np.ndarray]] = {}
    raw = []
    for part in song.parts:
        key = (part.section.other_groove, part.section.bars, tuple(sorted(part.tracks.items())))
        if key not in cache:
            cache[key] = _raw_stems(style, song, part)
        raw.append(cache[key])

    # One gain per instrument, taken from the hook, or from the switch for the sounds that only it has.
    gains: dict[bool, dict[str, float]] = {False: {}, True: {}}
    order = sorted(range(len(song.parts)), key=lambda i: song.parts[i].name not in ("hook", "switch"))
    for index in order:
        part = song.parts[index]
        end = _frames(part.section.bars, per_tick)
        for track, stem in raw[index].items():
            bank = gains[part.section.other_groove]
            if track not in bank:
                bank[track] = dsp.db(
                    style.level_of(part.beat.groove, track) - mix.measured(stem[:end].astype(float))
                )
    return _Prepared(raw, gains, per_tick, _frames(song.bars + TAIL_BARS, per_tick))


def _laid(song: Song, prepared: _Prepared, track: str | None = None):
    """The parts after each other: the sum and the backing of it. With `track`, that instrument alone."""
    total, per_tick = prepared.total, prepared.per_tick
    premix, backing = np.zeros((total, 2)), np.zeros((total, 2))
    for part, stems in zip(song.parts, prepared.raw, strict=True):
        if track is not None:
            if track not in stems:
                continue
            stems = {track: stems[track]}
        bus, behind = _bus(part, stems, prepared.gains[part.section.other_groove], per_tick)
        start = _frames(part.start_bar, per_tick)
        length = min(len(bus), total - start)
        premix[start : start + length] += bus[:length]
        backing[start : start + length] += behind[:length]
    return premix, backing


def _hook(song: Song, per_tick: float) -> slice:
    part = next(part for part in song.parts if part.name == "hook")
    start = _frames(part.start_bar, per_tick)
    return slice(start, start + _frames(part.section.bars, per_tick))


def _effects(style: Style, song: Song, prepared: _Prepared, reference: float) -> np.ndarray:
    swells = [
        None
        if index + 1 == len(song.parts)
        else _swell(
            style,
            prepared.raw[index + 1],
            prepared.gains[song.parts[index + 1].section.other_groove],
            prepared.per_tick,
        )
        for index in range(len(song.parts))
    ]
    return _transitions(style, song, prepared.total, prepared.per_tick, reference, swells)


def render_song(style: Style, song: Song) -> Audio:
    prepared = _prepared(style, song)
    premix, backing = _laid(song, prepared)
    hook = _hook(song, prepared.per_tick)
    reference = float(np.abs(premix[hook]).max())
    premix += _effects(style, song, prepared, reference)
    gain = dsp.db(HEADROOM_DB) / reference
    premix *= gain
    backing *= gain
    drive = mix.drive_for(premix[hook], MASTER_LUFS)
    return Audio(mix.master(premix, drive), backing, hook)


def render_stems(style: Style, song: Song):
    """Every instrument alone and the transitions, as (name, frames x 2), at the level they have in the song
    before the master. They add up to what the master gets. One at a time, so that a long song fits in memory.
    """
    prepared = _prepared(style, song)
    premix, _ = _laid(song, prepared)
    reference = float(np.abs(premix[_hook(song, prepared.per_tick)]).max())
    del premix
    gain = dsp.db(HEADROOM_DB) / reference
    for track in dict.fromkeys(name for stems in prepared.raw for name in stems):
        yield track, _laid(song, prepared, track)[0] * gain
    effects = _effects(style, song, prepared, reference)
    if np.abs(effects).max():
        yield "transitions", effects * gain


def _wrapped(premix: np.ndarray, length: int) -> np.ndarray:
    """What rings after the end comes back at the start, as when the loop is played again."""
    result = premix[:length].copy()
    tail = premix[length : 2 * length]
    result[: len(tail)] += tail
    return result


def render_hook_loop(style: Style, song: Song) -> np.ndarray:
    """The hook of a song with all its layers, as a loop without a seam. `song` is composed as a loop."""
    prepared = _prepared(style, song)
    premix = _wrapped(_laid(song, prepared)[0], _frames(song.bars, prepared.per_tick))
    premix *= dsp.db(HEADROOM_DB) / np.abs(premix).max()
    return mix.master(premix, mix.drive_for(premix, MASTER_LUFS))


def render_loop_stems(style: Style, song: Song):
    """Like render_stems, for a loop."""
    prepared = _prepared(style, song)
    length = _frames(song.bars, prepared.per_tick)
    gain = dsp.db(HEADROOM_DB) / np.abs(_wrapped(_laid(song, prepared)[0], length)).max()
    for track in prepared.raw[0]:
        yield track, _wrapped(_laid(song, prepared, track)[0], length) * gain


def render_loop(style: Style, seed: int) -> np.ndarray:
    """Drums and 808 of the hook alone, one round of the loop."""
    beat = generate(style, seed)
    tracks = {name: notes for name, notes in beat.tracks.items() if name in RHYTHM and notes}
    studio = Studio(Loop(f"{beat.style_id}-{seed}", "loop", beat.bpm, 8, tracks), style.hall_seconds)
    stems = [
        mix.at_loudness(_layer(track, style, beat, "")(studio), style.level_of(beat.groove, track))
        for track in tracks
    ]
    premix = np.sum(stems, axis=0)
    premix *= dsp.db(HEADROOM_DB) / np.abs(premix).max()
    return mix.master(premix, mix.drive_for(premix, MASTER_LUFS))
