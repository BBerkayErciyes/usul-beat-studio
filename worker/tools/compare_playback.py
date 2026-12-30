"""Compares what the browser has added up with the engine and with the exported file.

uv run python tools/compare_playback.py DIRECTORY [--without-file]
reads DIRECTORY/case.json and the 32 bit floats next to it, written by web/measure, and writes closeness.json.
The limits are in docs/validation/editor-playback.md.

uv run python tools/compare_playback.py --cases DIRECTORY
writes what web/measure/run.mjs gets: a song of each style, and one of four minutes.
"""

import json
import sys
from pathlib import Path

import numpy as np

from usul_worker.beat import edited
from usul_worker.beat.choice import AUTO, CHOICES
from usul_worker.beat.rap import generate
from usul_worker.beat.writing import written_for
from usul_worker.engine import mix
from usul_worker.pieces import frames
from usul_worker.playback import Playback, mastered
from usul_worker.song_job import KEYS, SONG_VERSION, SongMaker, SongRequest, edited_from
from usul_worker.song_render import _pieces_of
from usul_worker.style_file import OFFERED, load_style
from usul_worker.wav import decode_wav

EDGE_BARS = 2  # Of a part, where the file has what leads into and out of it.
SHORTEST_BARS = 8
SEED, LONG_STYLE = 1, "dark-atmos-draft"


def db(value: float) -> float:
    return round(float(20 * np.log10(max(value, 1e-12))), 2)


def peaks(ours: np.ndarray, engine: np.ndarray) -> float:
    """Largest difference to largest sample."""
    return db(np.abs(ours - engine).max() / max(np.abs(engine).max(), 1e-12))


def compared(directory: Path, with_file: bool = True) -> dict:
    case = json.loads((directory / "case.json").read_text(encoding="utf-8"))
    payload, data = case["payload"], case["song"]
    style = load_style(payload["styleId"])
    engine = Playback(style, payload)
    written = written_for(style, payload["seed"])
    song = edited.read(data, style.id, payload["seed"]).song
    per_tick = song.flat().seconds_per_tick
    file = exported(case, engine) if with_file else None
    starts = np.cumsum([0, *(part.section.bars for part in song.parts)])

    def read(name: str) -> np.ndarray:
        return np.fromfile(directory / name, "<f4").reshape(-1, 2).astype(float)

    parts = []
    for each in case["parts"]:
        index, levels = each["index"], each["levels"]
        part, pieces = song.parts[index], _pieces_of(written, song, song.parts[index])
        tracks = {
            track: peaks(read(name), engine._preview.plain(pieces[track])[0])
            for track, name in each["tracks"].items()
            if track in pieces
        }
        premix = engine._mixed(song, index)
        engine.forget()
        ours, played = read(each["premix"]), read(each["master"])
        whole = mastered(premix * levels["drive"]) * levels["trim"]
        result = {
            "index": index,
            "name": part.name,
            "tracks": tracks,
            "part": peaks(ours, premix),
            "master": db(np.sqrt(((played - whole) ** 2).sum() / (whole**2).sum())),
        }
        if file is not None and part.section.bars >= SHORTEST_BARS:
            first, last = (frames(bar, per_tick) for bar in (EDGE_BARS, part.section.bars - EDGE_BARS))
            at = frames(int(starts[index]), per_tick)
            ours_lufs, file_lufs = (
                mix.measured(played[first:last]),
                mix.measured(file[at + first : at + last]),
            )
            result |= {"lufs": round(ours_lufs, 2), "fileLufs": round(file_lufs, 2)}
            result["loudness"] = round(ours_lufs - file_lufs, 2)
        parts.append(result)
    return {"case": case["name"], "parts": parts}


def exported(case: dict, engine: Playback) -> np.ndarray:
    """The file of the edited song, with the levels that the studio saves with it."""
    payload, data = case["payload"], json.loads(json.dumps(case["song"]))
    song, loop = json.loads(engine.gains())
    engine.forget()
    data["song"]["gains"] = song
    if data["loop"] is not None:
        data["loop"]["gains"] = loop
    request = SongRequest(
        job_id="measured",
        style_id=payload["styleId"],
        bpm=payload["bpm"],
        tonic=KEYS.index(payload["key"]),
        length=payload["length"],
        seed=payload["seed"],
        model_version=SONG_VERSION,
        layers={layer: sound for layer, sound in payload["layers"].items() if sound != AUTO},
        edited=edited_from({**payload, "song": data}),
    )
    style, maker = load_style(payload["styleId"]), SongMaker()
    loop = maker.loop(request, style) if payload["length"] == "loop" else b""
    return decode_wav(maker.song(request, style, loop).wav)


def cases() -> dict[str, dict]:
    """The first approved seed of every style."""
    result = {}
    for style_id, length in (*((each, "2min") for each in OFFERED), (LONG_STYLE, "4min")):
        beat = generate(written_for(load_style(style_id), SEED), SEED)
        payload = {
            "styleId": style_id,
            "bpm": beat.bpm,
            "key": KEYS[beat.tonic],
            "length": length,
            "seed": SEED,
            "layers": dict.fromkeys(CHOICES, AUTO),
        }
        name = "long" if length == "4min" else style_id.removesuffix("-draft")
        result[name] = {"name": name, "payload": payload, "everyPart": length == "4min"}
    return result


if __name__ == "__main__" and sys.argv[1] == "--cases":
    for name, case in cases().items():
        (Path(sys.argv[2]) / f"{name}.json").write_text(json.dumps(case), encoding="utf-8")
elif __name__ == "__main__":
    of = Path(sys.argv[1])
    (of / "closeness.json").write_text(
        json.dumps(compared(of, "--without-file" not in sys.argv), indent=1), encoding="utf-8"
    )
