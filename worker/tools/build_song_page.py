# ruff: noqa: RUF001, E501 (the page text is Turkish)
"""Writes index.html next to the files of `usul-beat song-test`, in Turkish for the project owner.

uv run python tools/build_song_page.py ../output/song-test
"""

import argparse
import json
from pathlib import Path

from build_listening_page import build

INTRO = """<p class="warning">Bu sayfadaki sesleri <strong>henüz kimse dinlemedi</strong>. Yalnızca ölçüldüler.
Ölçüm, kulağa iyi geldiklerini ya da birbirinden farklı duyulduklarını göstermez.</p>
<p>Kulaklık tak, sesi bir kez ayarla. Sıra önem sırasıdır. Toplam çalma süresi __MINUTES__ dakika. Şarkıların
altında bölümlerin başlangıç zamanları yazıyor. Döngüler yalnız davul ve 808'dir ve iki kez çalar. Ritim
aileleri yeni: onayladığın dark ritim bunlardan yalnız biri ("classic").</p>
"""

SECTION_NAMES = {"switch": "beat switch"}


def clock(seconds: float) -> str:
    return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"


def songs(listing: list[dict], style: str, title: str, intro: str, questions: list[str]) -> dict:
    files = []
    for song in (each for each in listing if each["style"] == style):
        form = " · ".join(f"{clock(at)} {SECTION_NAMES.get(name, name)}" for name, at in song["sections"])
        groove = song["groove"] + (f" → {song['switch_groove']}" if song["switch_groove"] else "")
        files.append(
            (
                f"{song['name']}.wav",
                f"{song['name']} (seed {song['seed']})",
                f"{song['bpm']} BPM, {song['key']}, ritim: {groove}. {form}",
            )
        )
    return {"title": title, "intro": intro, "files": files, "questions": questions}


def loops(listing: list[dict], style: str, title: str) -> dict:
    files = [
        (
            f"{each['name']}.wav",
            each["name"],
            f"{each['bpm']} BPM, {each['groove']}. {', '.join(each['sounds'].values())}",
        )
        for each in listing
        if each["style"] == style
    ]
    return {
        "title": title,
        "intro": "Yalnız davul ve 808. Soru tek: bunlar ayrı beat'ler gibi mi duyuluyor?",
        "files": files,
        "questions": [
            "Hangileri birbirine fazla benziyor? (numaralar)",
            "Hangileri üstüne rap söylenecek kadar iyi? (numaralar)",
            "Bozuk ya da yanlış gelen bir ses var mı? Hangisinde?",
        ],
    }


def sections(data: dict) -> list[dict]:
    return [
        songs(
            data["songs"],
            "dark",
            "Dark: üç tam şarkı",
            "Melodi çan, seyrek. Piyano ve üç destek katmanı yok. Verse'te melodi susar.",
            [
                "Hâlâ fon ya da oyun müziği gibi mi? Ne zaman?",
                "Verse'lerin üstüne rap söyleyebilir misin?",
                "Geçişler (riser, darbe, davulun susması, filtre) işe yarıyor mu? Rahatsız eden var mı?",
                "Üç şarkı birbirinden açıkça farklı mı?",
            ],
        ),
        songs(
            data["songs"],
            "hard",
            "Hard: üç tam şarkı",
            "Yön A. Ortada beat switch: başka ritim ve sesler, aynı tempo ve ton.",
            [
                "A yönünün karakteri korunmuş mu?",
                "Beat switch işe yarıyor mu?",
                "Üç şarkı birbirinden açıkça farklı mı?",
            ],
        ),
        loops(data["loops"], "dark", "Dark: 6 ritim döngüsü (seed 1 ile 6)"),
        loops(data["loops"], "hard", "Hard: 6 ritim döngüsü (seed 1 ile 6)"),
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description="The listening page of the song test.")
    parser.add_argument("directory", type=Path, help="the output folder of usul-beat song-test")
    arguments = parser.parse_args()
    data = json.loads((arguments.directory / "songs.json").read_text(encoding="utf-8"))
    page = arguments.directory / "index.html"
    text = build(
        arguments.directory,
        sections(data),
        title="Dinleme: tam şarkılar ve çeşitlilik",
        intro=INTRO,
        store="usul-listening-songs-1",
        answers="Dinleme cevapları (şarkı testi)",
    )
    page.write_text(text, encoding="utf-8", newline="\n")
    print(page.resolve())


if __name__ == "__main__":
    main()
