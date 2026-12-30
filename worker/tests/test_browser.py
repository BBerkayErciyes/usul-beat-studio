"""The generator of the static demo: the same files as the worker, with numpy and mido only."""

import importlib.util
import json
import subprocess
import sys
import zipfile
import zlib
from dataclasses import replace
from importlib.metadata import files
from pathlib import Path

import numpy as np
import pytest
import yaml
from job_requests import song_body

from usul_worker import crew, song_job
from usul_worker.browser import Generator
from usul_worker.crew import help_with
from usul_worker.engine.sounds import SOUNDS
from usul_worker.messages import read_request
from usul_worker.pieces import Piece
from usul_worker.song_job import SongMaker, make_song
from usul_worker.sound_pack import packed, unpacked
from usul_worker.style_file import OFFERED, STYLES_DIR, load_style

TOOL = Path(__file__).parents[1] / "tools" / "build_demo_assets.py"


@pytest.fixture(scope="module")
def tool():
    spec = importlib.util.spec_from_file_location("build_demo_assets", TOOL)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize(
    ("style_id", "changes"),
    [
        ("dark-atmos-draft", {"length": "loop", "bpm": None, "key": None}),
        ("hard-weight-draft", {"length": "loop", "bpm": 170, "key": "A#"}),
        ("dark-atmos-rich-draft", {"length": "loop", "bpm": None, "key": None}),
    ],
)
def test_the_browser_makes_the_files_of_the_worker(tool, style_id, changes):
    body = song_body(styleId=style_id, **changes)
    worker = make_song(read_request(body), load_style(style_id))
    midi, wav, loop, metadata, bpm, key = Generator(json.dumps(tool.generator_data())).make(body.decode())
    assert (midi, wav, loop, metadata.encode()) == (worker.midi, worker.wav, worker.loop, worker.metadata)
    assert (bpm, key) == (worker.bpm, worker.key)


def test_the_loop_of_a_song_is_given_first(tool, monkeypatch):
    calls = []
    monkeypatch.setattr(SongMaker, "loop", lambda *_: b"loop")
    monkeypatch.setattr(SongMaker, "song", lambda *_: calls.append("song"))
    generator = Generator(json.dumps(tool.generator_data()))
    for length in ("2min", "loop"):
        body = song_body(styleId="drill-draft", length=length)
        assert generator.start(body.decode(), lambda *loop: calls.append(loop)).step(False) == 0
    expected = SongMaker().tempo_and_key(read_request(body), load_style("drill-draft"))
    assert calls == [(b"loop", *expected), "song", "song"]


def made_with_helpers(generator, body, *, until=1000):
    """As generator.worker.ts does it. After `until` tasks there are no helpers any more."""
    making, done = generator.start(body), 0
    while count := making.step(done < until):
        for number in range(count):
            if done < until:
                if number % 3 == 2:  # The one that makes the song works too.
                    making.do(number)
                else:
                    making.answer(number, help_with(making.task(number)))
                done += 1
    return making.made(), done


def test_helpers_change_no_byte_and_a_kept_instrument_is_not_made_again(tool):
    data = json.dumps(tool.generator_data())
    body = song_body(styleId="hard-weight-draft", length="loop", bpm=170, key="A#").decode()
    alone = Generator(data).make(body)
    generator = Generator(data)
    helped, tasks = made_with_helpers(generator, body)
    assert helped == alone
    again, fewer = made_with_helpers(generator, body)
    assert again == alone
    assert fewer < tasks
    # A song that is given up in the middle leaves nothing for the next one, which asks for as much as this.
    given_up = Generator(data)
    other = given_up.start(song_body(styleId="hard-weight-draft", length="loop", bpm=164, key="C").decode())
    for _ in range(3):
        for number in range(other.step(True)):
            other.answer(number, help_with(other.task(number)))
    assert made_with_helpers(given_up, body)[0] == alone
    # The helpers are lost in the middle of the work.
    assert made_with_helpers(Generator(data), body, until=tasks // 2) == (alone, tasks // 2)


def test_a_song_with_helpers_is_the_song_without(tool, monkeypatch):
    """The intro, which ends with a swell, and the hook stand for a song: a whole one takes a minute."""
    whole = song_job.song_with

    def short(*args, **kwargs):
        song = whole(*args, **kwargs)
        return song if len(song.parts) < 2 else replace(song, parts=song.parts[:2])

    monkeypatch.setattr(song_job, "song_with", short)
    data = json.dumps(tool.generator_data())
    body = song_body(styleId="hard-weight-draft", length="2min", bpm=None, key=None, seed=1).decode()
    assert made_with_helpers(Generator(data), body)[0] == Generator(data).make(body)


def test_old_instruments_are_given_up(monkeypatch):
    piece = Piece("kick", (), (), (), 140, 8, 1.0)
    pieces = [replace(piece, bpm=bpm) for bpm in range(140, 144)]
    monkeypatch.setattr(Piece, "render", lambda self: np.zeros(100, np.float32))
    monkeypatch.setattr(crew, "KEPT", 800)
    bench = crew.Crew()
    bench.prepare(pieces[:3])
    bench.prepare(pieces[:1])
    bench.prepare(pieces[3:])
    assert set(bench._pieces) == {pieces[0].key, pieces[2].key, pieces[3].key} - {pieces[1].key}


def test_packed_sounds_lose_nothing(tool):
    before = after = 0
    for file in SOUNDS.glob("*.wav"):
        content = file.read_bytes()
        small = packed(content)
        assert unpacked(small) == content
        before, after = before + len(zlib.compress(content, 9)), after + len(zlib.compress(small, 9))
    assert after < 0.75 * before


def test_sounds_that_are_left_out_are_not_played(tool):
    code = [*Path(tool.PACKAGE).rglob("*.py"), *STYLES_DIR.glob("*.yaml")]
    text = "".join(file.read_text(encoding="utf-8") for file in code)
    assert all(name in {file.stem for file in SOUNDS.iterdir()} and name not in text for name in tool.UNUSED)


def test_the_archive_is_enough_and_always_the_same(tool, tmp_path):
    """An interpreter that sees the archive, numpy and the standard library, and nothing else installed."""
    first, second = tmp_path / "first.zip", tmp_path / "second.zip"
    tool.write_core(first)
    tool.write_core(second)
    assert first.read_bytes() == second.read_bytes()

    core = tmp_path / "core"
    with zipfile.ZipFile(first) as archive:
        archive.extractall(core)
    numpy = Path(str(next(file for file in files("numpy") if file.name == "__init__.py").locate())).parents[1]
    program = (
        "import sys; sys.path[:0] = [sys.argv[1]]; sys.path.append(sys.argv[2])\n"
        "from pathlib import Path\n"
        "from usul_worker.browser import Generator\n"
        "core = Path(sys.argv[1])\n"
        "make = Generator((core / 'generator.json').read_text(encoding='utf-8'), str(core / 'sounds')).make\n"
        "make(sys.argv[3])\n"
        "print(sys.modules['usul_worker'].__file__)\n"
        "assert not {'yaml', 'jsonschema', 'pydantic'} & set(sys.modules)\n"
    )
    body = song_body(styleId=OFFERED[0], length="loop").decode()
    result = subprocess.run(
        [sys.executable, "-I", "-S", "-c", program, str(core), str(numpy), body],
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr
    assert str(tmp_path) in result.stdout


def test_page_data_is_what_the_studio_offers(tool):
    """StyleCatalog.java reads the same files: it sorts the styles and keeps the order of the choices."""
    data = tool.page_data()
    assert [style["id"] for style in data["styles"]] == sorted(OFFERED)
    assert set(OFFERED) == {file.stem for file in STYLES_DIR.glob("*.yaml")}
    for style in data["styles"]:
        written = yaml.safe_load((STYLES_DIR / f"{style['id']}.yaml").read_text(encoding="utf-8"))
        while "choices" not in written:
            written = yaml.safe_load((STYLES_DIR / f"{written['extends']}.yaml").read_text(encoding="utf-8"))
        choices = {str(layer): sounds for layer, sounds in written["choices"].items()}
        assert [(layer["id"], layer["sounds"]) for layer in style["layers"]] == list(choices.items())
    assert all(style["tempo"]["min"] < style["tempo"]["max"] for style in data["styles"])


def test_a_finished_song_is_opened_for_editing(tool):
    payload = {"styleId": "boom-bap-draft", "bpm": 90, "key": "F", "length": "loop", "seed": 5, "layers": {}}
    opened = json.loads(Generator(json.dumps(tool.generator_data())).edit(json.dumps(payload)).open())
    assert opened["song"]["song"]["parts"]
