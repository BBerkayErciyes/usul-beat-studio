# ruff: noqa: RUF001, E501 (the page text is Turkish)
"""Renders the excerpts of phase 6 and writes their listening page, in Turkish for the project owner.

uv run python tools/build_variety_page.py ../output/variety-test

Four new styles with two seeds each, then three seeds in a row of an approved style and of a new one. The seeds
are the first ones, not a choice of the best.
"""

import argparse
import json
import time
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from build_listening_page import build

from usul_worker.beat.arrange import compose
from usul_worker.beat.song import BAR
from usul_worker.engine.dsp import SR
from usul_worker.song_render import render_hook_loop, render_loop_stems, render_song
from usul_worker.style_file import load_style
from usul_worker.team import Team
from usul_worker.wav import encode_wav

INTRO = """<p class="warning">Bu sayfadaki yeni sesleri <strong>henüz kimse dinlemedi</strong>. Yalnızca ölçüldüler.
Ölçüm, kulağa iyi geldiklerini göstermez.</p>
<p>Kulaklık tak, sesi bir kez ayarla. Toplam çalma süresi __MINUTES__ dakika. Seed'ler seçilmedi, hepsi ilk
seed'ler. Bölüm 1 ile 4 yeni stiller, bölüm 5 ile 7 "şarkılar birbirine benziyor" sorununun eski ve yeni hali.</p>
"""
STYLES = {
    "drill": ("Drill", "Kırık kick, geç gelen ikinci trampet, kayan 808, üçlü hi-hat."),
    "boom-bap": (
        "Boom Bap",
        "Swing'li davul, 808 yerine çalınmış bas, elektro piyano ve gitar akorları, plak sesi.",
    ),
    "melodic-trap": ("Melodic Trap", "Yarım tempo davul, uzun 808, gitar, arp, kalimba ve yumuşak lead'ler."),
    "memphis-phonk": ("Memphis Phonk", "2 ve 4'te clap, kısa ve kirli 808, cowbell melodisi, koyu pad."),
}
SEEDS = (1, 2)
SECONDS = 41
IN_A_ROW = (1, 2, 3)


def style_of(name: str):
    return load_style(f"{name}-draft")


def faded(sound: np.ndarray, start: float = 0.01, end: float = 0.4) -> np.ndarray:
    result = sound.copy()
    first, last = round(start * SR), round(end * SR)
    result[:first] *= np.linspace(0, 1, first)[:, None]
    result[-last:] *= np.linspace(1, 0, last)[:, None]
    return result


def excerpt(team: Team, name: str, seed: int) -> tuple[np.ndarray, str]:
    """The last two bars of the intro, the hook and the start of the verse."""
    style = style_of(name)
    song = compose(style, seed)
    per_bar = BAR * song.flat().seconds_per_tick
    start = round((song.parts[1].start_bar - 2) * per_bar * SR)
    mix = render_song(style, song, team).mix[start : start + SECONDS * SR]
    sounds = song.beat.sounds
    lines = ", ".join(sounds[track] for track in ("lead", "keys", "second", "808") if track in sounds)
    return faded(mix, end=1.5), f"{song.beat.bpm} BPM, {song.beat.groove}. {lines}"


def in_a_row(team: Team, name: str) -> np.ndarray:
    style = style_of(name)
    pause = np.zeros((SR // 2, 2))
    loops = [faded(render_hook_loop(style, compose(style, seed, "loop"), team)) for seed in IN_A_ROW]
    return np.concatenate([part for loop in loops for part in (loop, pause)])


def melodies(team: Team, name: str) -> np.ndarray:
    """Four bars of the melody of each seed, without anything else, all equally loud."""
    style = style_of(name)
    parts = []
    for seed in (1, 2, 3, 4):
        song = compose(style, seed, "loop")
        stems = dict(render_loop_stems(style, song, team))
        melody = stems["lead"] if "lead" in stems else stems["melody"]
        cut = melody[: round(4 * BAR * song.flat().seconds_per_tick * SR)]
        parts += [faded(cut * 0.12 / np.sqrt(np.mean(cut**2) + 1e-12)), np.zeros((SR // 2, 2))]
    return np.clip(np.concatenate(parts), -0.98, 0.98)


def render(directory: Path) -> dict[str, str]:
    hints = {}
    with TemporaryDirectory() as root:
        team = Team(Path(root), 3, 4_000_000_000)
        team.start()
        try:
            for name in STYLES:
                for seed in SEEDS:
                    started = time.monotonic()
                    sound, hints[f"{name}-{seed}"] = excerpt(team, name, seed)
                    (directory / f"{name}-{seed}.wav").write_bytes(encode_wav(sound))
                    print(
                        name, seed, f"{time.monotonic() - started:.0f} s", hints[f"{name}-{seed}"], flush=True
                    )
            for name in ("dark-atmos", "hard-weight", "drill", "memphis-phonk"):
                (directory / f"row-{name}.wav").write_bytes(encode_wav(in_a_row(team, name)))
            for name in ("dark-atmos", "melodic-trap"):
                (directory / f"melody-{name}.wav").write_bytes(encode_wav(melodies(team, name)))
        finally:
            team.close()
    return hints


def sections(hints: dict[str, str]) -> list[dict]:
    result = [
        {
            "title": title,
            "intro": intro,
            "files": [
                (f"{name}-{seed}.wav", f"{title}, seed {seed}", hints[f"{name}-{seed}"]) for seed in SEEDS
            ],
            "questions": [
                "Bu, adını taşıdığı stil gibi mi duyuluyor? Değilse ne eksik?",
                "Rahatsız eden ya da ucuz gelen bir ses var mı? Hangisi?",
            ],
        }
        for name, (title, intro) in STYLES.items()
    ]
    pairs = (
        (
            "row",
            "dark-atmos",
            "drill",
            "Üç seed arka arkaya: eski Dark, yeni Drill",
            "Seed 1, 2 ve 3, her biri 8 bar.",
        ),
        (
            "row",
            "hard-weight",
            "memphis-phonk",
            "Üç seed arka arkaya: eski Hard, yeni Memphis Phonk",
            "Seed 1, 2 ve 3, her biri 8 bar.",
        ),
        (
            "melody",
            "dark-atmos",
            "melodic-trap",
            "Yalnız melodi: eski Dark, yeni Melodic Trap",
            'Seed 1 ile 4, her birinden 4 bar. Söylediğin "din din din" eskisinde duyulmalı.',
        ),
    )
    for kind, old, new, title, intro in pairs:
        result.append(
            {
                "title": title,
                "intro": intro,
                "files": [
                    (f"{kind}-{old}.wav", "Eski", "Onaylı stil, değişmedi"),
                    (f"{kind}-{new}.wav", "Yeni", "Melodi, akor, dizi ve ses seed'den"),
                ],
                "choice": ("Yenisinde seed'ler birbirinden açıkça farklı mı?", ["Evet", "Biraz", "Hayır"]),
            }
        )
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="The listening page of phase 6.")
    parser.add_argument("directory", type=Path)
    parser.add_argument("--page-only", action="store_true", help="the sounds are there already")
    arguments = parser.parse_args()
    directory = arguments.directory
    directory.mkdir(parents=True, exist_ok=True)
    listing = directory / "songs.json"
    if not arguments.page_only:
        listing.write_text(json.dumps(render(directory), indent=2), encoding="utf-8")
    text = build(
        directory,
        sections(json.loads(listing.read_text(encoding="utf-8"))),
        title="Dinleme: yeni stiller ve çeşitlilik",
        intro=INTRO,
        store="usul-listening-variety-1",
        answers="Dinleme cevapları (çeşitlilik testi)",
    )
    page = directory / "index.html"
    page.write_text(text, encoding="utf-8", newline="\n")
    print(page.resolve())


if __name__ == "__main__":
    main()
