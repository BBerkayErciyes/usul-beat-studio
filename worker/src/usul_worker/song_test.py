"""`usul-beat song-test`: full songs of both styles and rhythm loops to judge how much seeds differ."""

import json
from collections.abc import Mapping, Sequence
from pathlib import Path

import numpy as np

from usul_worker.beat.arrange import Song, compose
from usul_worker.beat.rap import generate
from usul_worker.engine import dsp, mix
from usul_worker.engine.dsp import SR
from usul_worker.song_midi import write_midi
from usul_worker.song_render import Audio, render_loop, render_song
from usul_worker.sound_test_checks import band, decibels, levels
from usul_worker.style_file import load_style
from usul_worker.wav import encode_wav

STYLES = {"dark": "dark-atmos-draft", "hard": "hard-weight-draft"}
# Seed 4 of hard plays the groove of direction A as it was heard.
SONG_SEEDS = {"dark": (1, 2, 3), "hard": (1, 2, 4)}
LOOP_SEEDS = (1, 2, 3, 4, 5, 6)
LOOP_ROUNDS = 2


def times_of(song: Song) -> list[tuple[str, float]]:
    """(section, seconds from the start)."""
    return [(part.name, round(part.start_bar * 240 / song.beat.bpm, 1)) for part in song.parts]


def voice_room(song: Song, audio: Audio) -> float:
    """1 to 4 kHz of the backing: the verses against the hooks, in dB. Below 0: the verses leave room."""
    middle = band(audio.backing, 1000, 4000)
    energy: dict[str, list[float]] = {"hook": [], "verse": []}
    for part in song.parts:
        if part.name in energy:
            start = round(part.start_bar * 240 / song.beat.bpm * SR)
            end = start + round(part.section.bars * 240 / song.beat.bpm * SR)
            energy[part.name].append(float((middle[start:end] ** 2).mean()))
    return decibels(np.mean(energy["verse"]), np.mean(energy["hook"]))


def description(song: Song) -> dict:
    beat = song.beat
    switched = next((part.beat for part in song.parts if part.section.other_groove), None)
    return {
        "seed": beat.seed,
        "bpm": beat.bpm,
        "key": beat.key,
        "groove": beat.groove,
        "switch_groove": switched.groove if switched else None,
        "sounds": dict(beat.sounds),
        "pad": song.pad or None,
        "motif": song.motif,
        "seconds": round((song.bars + 2) * 240 / beat.bpm, 1),
        "sections": times_of(song),
    }


def _match(audio: dict[str, np.ndarray], parts: dict[str, slice]) -> None:
    """Turns every file down to the quietest one, measured on its hook (a loop: on all of it)."""
    measured = {name: mix.measured(samples[parts[name]]) for name, samples in audio.items()}
    for name, samples in audio.items():
        samples *= dsp.db(min(measured.values()) - measured[name])


def write_song_test(
    directory: Path,
    styles: Sequence[str] = tuple(STYLES),
    song_seeds: Mapping[str, Sequence[int]] = SONG_SEEDS,
    loop_seeds: Sequence[int] = LOOP_SEEDS,
) -> str:
    """Writes the files and returns the measurements."""
    directory.mkdir(parents=True, exist_ok=True)
    audio: dict[str, np.ndarray] = {}
    hooks: dict[str, slice] = {}
    listing: dict[str, list] = {"songs": [], "loops": []}
    lines = []
    for short in styles:
        style = load_style(STYLES[short])
        for seed in song_seeds[short]:
            name = f"{short}-song-{seed}"
            song = compose(style, seed)
            rendered = render_song(style, song, backing=True)
            audio[name], hooks[name] = rendered.mix, rendered.hook
            (directory / f"{name}.mid").write_bytes(write_midi(song.flat()))
            listing["songs"].append({"name": name, "style": short, **description(song)})
            lines.append(
                f"{name}: verse against hook, 1-4 kHz without drums: {voice_room(song, rendered):.1f} dB"
            )
        for seed in loop_seeds:
            name = f"{short}-loop-{seed}"
            audio[name] = render_loop(style, seed)
            hooks[name] = slice(None)
            beat = generate(style, seed)
            listing["loops"].append(
                {
                    "name": name,
                    "style": short,
                    "seed": seed,
                    "bpm": beat.bpm,
                    "groove": beat.groove,
                    "sounds": dict(beat.sounds),
                }
            )
    _match(audio, hooks)
    for name, samples in audio.items():
        rounds = LOOP_ROUNDS if "-loop-" in name else 1
        (directory / f"{name}.wav").write_bytes(encode_wav(np.tile(samples, (rounds, 1))))
        measured = levels(samples)
        measured.pop("seam")
        lines.append(f"{name}: " + ", ".join(f"{key} {value:g}" for key, value in measured.items()))
    (directory / "songs.json").write_text(
        json.dumps(listing, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    text = "\n".join(lines) + "\n"
    (directory / "measurements.txt").write_text(text, encoding="utf-8", newline="\n")
    return text
