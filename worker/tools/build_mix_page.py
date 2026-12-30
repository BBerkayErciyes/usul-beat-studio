# ruff: noqa: RUF001 (the page text is Turkish)
"""The listening page of the finished mix: the same beats without and with it.

uv run python tools/build_mix_page.py ../output/mix-test

Both have the same loudness, so the difference is the mix and not the volume. One process, about four minutes.
"""

import argparse
import time
from pathlib import Path

from build_listening_page import build

from usul_worker.beat.arrange import compose
from usul_worker.engine import dsp
from usul_worker.song_render import render_hook_loop
from usul_worker.style_file import load_style
from usul_worker.wav import encode_wav

SEEDS = (1, 5)
STYLES = {
    "dark-atmos-draft": "Atmospheric Dark Trap",
    "hard-weight-draft": "Hard Experimental Trap",
    "drill-draft": "Drill",
    "boom-bap-draft": "Boom Bap",
    "melodic-trap-draft": "Melodic Trap",
    "memphis-phonk-draft": "Memphis Phonk",
}
INTRO = (
    "Her beat iki kez var: bugünkü miks ve yeni “Bitmiş miks”. Notalar, sesler ve ses yüksekliği aynı, "
    "yalnızca miks farklı. Kulaklıkla dinle, mümkünse bir kez de telefon hoparlöründen. "
    "Seçenek varsayılan olarak kapalı: onaylı seed'ler değişmedi."
)


def render(directory: Path) -> None:
    dsp.threads = 1
    for style_id in STYLES:
        style = load_style(style_id)
        started = time.monotonic()
        for seed in SEEDS:
            song = compose(style, seed, "loop")
            for name, polished in (("before", False), ("after", True)):
                loop = render_hook_loop(style, song, polished=polished)
                (directory / f"{style_id}-{seed}-{name}.wav").write_bytes(encode_wav(loop))
        print(style_id, f"{time.monotonic() - started:.0f} s", flush=True)


def sections() -> list[dict]:
    return [
        {
            "title": title,
            "intro": "Önce eskisini, sonra yenisini dinle. İstersen geri dön.",
            "files": [
                (f"{style_id}-{seed}-{name}.wav", f"Seed {seed}, {label}", "")
                for seed in SEEDS
                for name, label in (("before", "bugünkü miks"), ("after", "bitmiş miks"))
            ],
            "questions": ["Yenisinde kötüleşen bir şey var mı (cızırtı, ezilme, ince bas, sert tiz)?"],
            "choice": ("Hangisi daha bitmiş?", ["Bugünkü", "Fark yok", "Bitmiş miks"]),
        }
        for style_id, title in STYLES.items()
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description="The listening page of the finished mix.")
    parser.add_argument("directory", type=Path)
    parser.add_argument("--page-only", action="store_true", help="the sounds are there already")
    arguments = parser.parse_args()
    directory = arguments.directory
    directory.mkdir(parents=True, exist_ok=True)
    if not arguments.page_only:
        render(directory)
    text = build(
        directory,
        sections(),
        title="Dinleme: miks, önce ve sonra",
        intro=INTRO,
        store="usul-listening-mix-1",
        answers="Dinleme cevapları (miks testi)",
    )
    page = directory / "index.html"
    page.write_text(text, encoding="utf-8", newline="\n")
    print(page.resolve())


if __name__ == "__main__":
    main()
