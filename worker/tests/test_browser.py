"""The generator of the static demo: the same files as the worker, with the standard library and mido only."""

import importlib.util
import json
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest
from beats import DARBUKA, ROMAN
from job_requests import request_message

from usul_worker.beat.request import beat_of, request_of
from usul_worker.browser import NO_WAV_YET, Generator
from usul_worker.catalog import catalog, service_drum_model, service_kit
from usul_worker.description import describe_preset, read_preset
from usul_worker.export import encode_beat
from usul_worker.messages import read_request
from usul_worker.sampler import Sampler
from usul_worker.usul_template import load_usul

TOOL = Path(__file__).parents[1] / "tools" / "build_demo_assets.py"
KIT = "darbuka-deep"


@pytest.fixture(scope="module")
def tool():
    spec = importlib.util.spec_from_file_location("build_demo_assets", TOOL)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def generator(tool):
    return Generator(json.dumps(tool.generator_data()))


@pytest.fixture(scope="module")
def sampler():
    return Sampler(service_kit(KIT))


def files_of_the_worker(message, sampler):
    request = read_request(json.dumps(message).encode())
    preset = catalog().preset(request.mix_preset) if request.mix_preset else None
    models = {request.drums.model: service_drum_model(request.drums.model)} if request.drums else None
    return encode_beat(beat_of(request, load_usul(request.usul_id), preset, models), sampler)


def kit_name(sampler):
    kit = sampler.kit
    return json.dumps({"name": kit.name, "version": kit.version, "sha256": kit.sha256})


def assert_same_files(generator, sampler, message):
    encoded = files_of_the_worker(message, sampler)
    midi, text = generator.make(json.dumps(message), kit_name(sampler))
    assert midi == encoded.midi
    wav = json.loads(encoded.metadata)["wav"]["sha256"]
    assert text.count(NO_WAV_YET) == 1
    assert text.replace(NO_WAV_YET, wav).encode() == encoded.metadata


@pytest.mark.parametrize("seed", [0, 7, 4294967295])
@pytest.mark.parametrize(("usul_id", "preset"), [(ROMAN, None), (DARBUKA, None), (DARBUKA, "trap-v3-1")])
def test_new_beat(generator, sampler, usul_id, preset, seed):
    message = request_message(
        usulId=usul_id, bpm=110.5, seed=seed, density=0.8, variation=1, groove=0.3, kit=KIT, mixPreset=preset
    )
    assert_same_files(generator, sampler, message)


def test_edited_beat(generator, sampler):
    parent = "3f0c2b7e-6d0f-4c7a-9b53-0f6f0f1c2a11"
    event = {"offset": 0, "stroke": "dum", "role": "user", "velocity": 90}
    message = request_message(
        usulId=DARBUKA,
        kit=KIT,
        mixPreset="trap-v2-1",
        parentJobId=parent,
        events=[event | {"gridTick": 0}, event | {"gridTick": 480, "stroke": "kick", "offset": -7}],
        mix={
            "darbukaSemitones": 1.5,
            "strokes": [{"stroke": "dum", "gainDb": -3, "semitones": 0, "muted": False}],
        },
    )
    message["type"] = "beat.render.requested.v3"
    assert_same_files(generator, sampler, message)
    assert request_of(message, is_edit=True).edit.parent_job_id == parent


def test_presets_survive_the_way_through_the_file():
    for preset in catalog().presets.values():
        assert read_preset(json.loads(json.dumps(describe_preset(preset)))) == preset


def test_the_archive_is_enough_and_always_the_same(tool, tmp_path):
    """An interpreter that sees the archive and the standard library, nothing that is installed."""
    first, second = tmp_path / "first.zip", tmp_path / "second.zip"
    tool.write_core(first)
    tool.write_core(second)
    assert first.read_bytes() == second.read_bytes()

    with zipfile.ZipFile(first) as archive:
        archive.extractall(tmp_path / "core")
    program = (
        "import sys; sys.path.insert(0, sys.argv[1])\n"
        "from pathlib import Path\n"
        "from usul_worker.browser import Generator\n"
        "Generator(Path(sys.argv[1], 'generator.json').read_text(encoding='utf-8'))\n"
        "print(usul := sys.modules['usul_worker'].__file__)\n"
        "assert not {'numpy', 'yaml', 'jsonschema', 'pydantic'} & set(sys.modules)\n"
    )
    result = subprocess.run(
        [sys.executable, "-I", "-S", "-c", program, str(tmp_path / "core")], capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr
    assert str(tmp_path) in result.stdout


def test_page_data_has_the_form_of_the_api(tool):
    data = tool.page_data()
    assert [usul["id"] for usul in data["usuls"]] == [DARBUKA, ROMAN]
    assert data["trapUsuls"] == [DARBUKA]
    assert not any(usul["verifiedByMusician"] for usul in data["usuls"])
    kits = data["kits"]
    assert kits["defaultKit"] == catalog().default_kit
    assert kits["defaultPreset"]["id"] == catalog().default_preset
    assert [kit["id"] for kit in kits["kits"]] == catalog().offered
    assert len({example["id"] for example in data["examples"]}) == len(data["examples"]) == 3


@pytest.mark.parametrize("seed", range(50))
def test_new_beat_with_learned_drums(generator, sampler, seed):
    style = ("rock", "funk", "hiphop")[seed % 3]
    message = request_message(
        usulId=DARBUKA,
        bpm=60 + seed * 2,
        seed=seed * 85_899_345,
        density=seed % 11 / 10,
        variation=seed % 7 / 6,
        groove=seed % 5 / 4,
        kit=KIT,
        mixPreset="trap-v3-1",
        drums={"style": style, "model": "gmd-gru-v1"},
    )
    assert_same_files(generator, sampler, message)
