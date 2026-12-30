"""The generator of the static demo: the same files as the worker, with numpy and mido only."""

import importlib.util
import json
import subprocess
import sys
import zipfile
from importlib.metadata import files
from pathlib import Path

import pytest
from job_requests import song_body

from usul_worker.browser import Generator
from usul_worker.messages import read_request
from usul_worker.song_job import SongMaker, make_song
from usul_worker.style_file import OFFERED, load_style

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


def test_the_loop_of_a_song_is_given_first(monkeypatch):
    calls = []
    monkeypatch.setattr(SongMaker, "loop", lambda *_: b"loop")
    monkeypatch.setattr(SongMaker, "song", lambda *_: calls.append("song"))
    for length in ("2min", "loop"):
        request = read_request(song_body(styleId="drill-draft", length=length))
        make_song(request, load_style("drill-draft"), lambda *loop: calls.append(loop))
    expected = SongMaker().tempo_and_key(request, load_style("drill-draft"))
    assert calls == [(b"loop", *expected), "song", "song"]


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


def test_page_data_has_the_form_of_the_api(tool):
    data = tool.page_data()
    assert [style["id"] for style in data["styles"]] == list(OFFERED)
    assert all(style["tempo"]["min"] < style["tempo"]["max"] for style in data["styles"])
