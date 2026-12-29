# ruff: noqa: RUF001, E501 (the page text is Turkish)
"""Renders the loops of phase 7 and writes their listening page, in Turkish for the project owner.

uv run python tools/build_rhythm_page.py ../output/rhythm-test

One seed for each style and several rhythms over it: the melody, the chords and the sounds are the same, so what
differs is the rhythm. The first loop of a style is a groove that was there before.
"""

import argparse
import json
import time
from pathlib import Path
from tempfile import TemporaryDirectory

from build_listening_page import build
from build_variety_page import faded, style_of

from usul_worker.beat.choice import song_with
from usul_worker.song_render import render_hook_loop
from usul_worker.team import Team
from usul_worker.wav import encode_wav

INTRO = """<p class="warning">Bu sayfadaki yeni ritimleri <strong>henüz kimse dinlemedi</strong>. Yalnızca ölçüldüler.</p>
<p>Kulaklık tak, sesi bir kez ayarla. Toplam çalma süresi __MINUTES__ dakika. Her bölümde melodi, akor ve sesler
aynıdır, yalnızca davul ve 808 değişir. Her bölümün ilk loop'u eskiden de olan bir ritimdir.</p>
"""
# Style: title, what to listen for, seed, rhythms with their Turkish names.
STYLES = {
    "drill": (
        "Drill",
        "Yeni: sessiz karşı trampet, üçlü hi-hat patlamaları, uzun ve koşan 808 kaydırmaları.",
        1,
        {
            "sliding": "Kayan (eski)",
            "counter": "Karşı trampet",
            "glide_run": "Koşan 808",
            "triplets": "Üçlemeler",
            "stop_and_go": "Dur kalk",
        },
    ),
    "boom-bap": (
        "Boom Bap",
        "Çıtırtı yok, yerinde yumuşak ve tonlu bir sis var.",
        1,
        {
            "head_nod": "Kafa sallatan (eski)",
            "chopped_break": "Kesik break",
            "half_time": "Yarım tempo",
            "triplets": "Üçlemeler",
            "one_drop": "One drop",
        },
    ),
    "melodic-trap": (
        "Melodic Trap",
        "Eskiden bütün ritimlerde trampet aynı yerdeydi.",
        1,
        {
            "glide": "Süzülen (eski)",
            "double_time": "Çift tempo",
            "dembow": "Dembow",
            "two_step": "Two step",
            "slow_motion": "Ağır çekim",
        },
    ),
    "memphis-phonk": (
        "Memphis Phonk",
        "Yeni: bozuk ve kalın cowbell sesleri, daha sert 808, daha belirgin davul. Çıtırtı yok.",
        5,
        {
            "cruise": "Seyir (eski)",
            "half_time": "Yarım tempo",
            "triplets": "Üçlemeler",
            "club": "Kulüp",
            "swagger": "Salınan",
        },
    ),
    "dark-atmos": (
        "Atmospheric Dark Trap",
        "Onaylı stil: Otomatik değişmedi. Yeni ritimler yalnızca elle seçilir.",
        1,
        {
            "classic": "Klasik (eski)",
            "double_time": "Çift tempo",
            "shuffle": "Shuffle",
            "displaced": "Yeri kayık trampet",
        },
    ),
    "hard-weight": (
        "Hard Experimental Trap",
        "Onaylı stil: Otomatik değişmedi. Yeni ritimler yalnızca elle seçilir.",
        1,
        {
            "weight": "Ağır (eski)",
            "march": "Marş",
            "triplets": "Üçlemeler",
            "stop_and_go": "Dur kalk",
        },
    ),
}


def render(directory: Path) -> dict[str, str]:
    hints = {}
    with TemporaryDirectory() as root:
        team = Team(Path(root), 3, 4_000_000_000)
        team.start()
        try:
            for name, (_, _, seed, rhythms) in STYLES.items():
                style = style_of(name)
                started = time.monotonic()
                for rhythm in rhythms:
                    song = song_with(style, seed, "loop", {"rhythm": rhythm})
                    sound = faded(render_hook_loop(style, song, team), end=0.05)
                    (directory / f"{name}-{rhythm}.wav").write_bytes(encode_wav(sound))
                    lead = song.beat.sounds.get("lead", "")
                    hints[f"{name}-{rhythm}"] = f"seed {seed}, {song.beat.bpm} BPM" + (
                        f", {lead}" if lead else ""
                    )
                print(name, f"{time.monotonic() - started:.0f} s", flush=True)
        finally:
            team.close()
    return hints


def sections(hints: dict[str, str]) -> list[dict]:
    return [
        {
            "title": title,
            "intro": intro,
            "files": [(f"{name}-{key}.wav", label, hints[f"{name}-{key}"]) for key, label in rhythms.items()],
            "questions": [
                "Ritimler birbirinden açıkça farklı mı? Aynı gelen ikisi varsa hangileri?",
                "Kötü ya da yanlış gelen ritim hangisi? Ne rahatsız ediyor?",
            ],
            "choice": ("Bu stil adını taşıdığı tür gibi mi?", ["Evet", "Biraz", "Hayır"]),
        }
        for name, (title, intro, _, rhythms) in STYLES.items()
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description="The listening page of phase 7.")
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
        title="Dinleme: aynı melodi, başka ritim",
        intro=INTRO,
        store="usul-listening-rhythm-1",
        answers="Dinleme cevapları (ritim testi)",
    )
    page = directory / "index.html"
    page.write_text(text, encoding="utf-8", newline="\n")
    print(page.resolve())


if __name__ == "__main__":
    main()
