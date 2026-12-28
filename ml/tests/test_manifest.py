from hashlib import sha256

import pytest
import yaml

from usul_ml.config import MANIFEST_PATH
from usul_ml.manifest import check_manifest, main

VALID = {
    "name": "Example set",
    "url": "https://example.org/set",
    "license": "CC-BY-4.0",
    "commercial_use": True,
    "attribution": "Example set by Example Author",
    "checksum": "sha256:" + "0" * 64,
    "notes": "Test entry",
}


def problems_for(**changes):
    source = {key: value for key, value in (VALID | changes).items() if value is not ...}
    return check_manifest({"sources": [source]})


def test_repository_manifest_passes():
    assert main([str(MANIFEST_PATH)]) == 0


def test_valid_source_passes():
    assert problems_for() == []


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({"license": ...}, "license is missing"),
        ({"license": None}, "license is missing"),
        ({"license": "  "}, "license is missing"),
        ({"license": "unknown"}, "does not name a license"),
        ({"license": "CC-BY-NC-4.0"}, "is NonCommercial"),
        ({"license": "Creative Commons Attribution-NonCommercial 4.0"}, "is NonCommercial"),
        ({"commercial_use": False}, "commercial_use must be true"),
        ({"commercial_use": ...}, "commercial_use must be true"),
        ({"commercial_use": "true"}, "commercial_use must be true"),
        ({"commercial_use": 1}, "commercial_use must be true"),
        ({"attribution": ...}, "attribution is missing"),
        ({"checksum": "md5:abc"}, "checksum must be"),
        ({"url": "http://example.org"}, "url must start with"),
        ({"licence": "CC0-1.0"}, "unknown field 'licence'"),
    ],
)
def test_policy_violation_is_reported(changes, expected):
    problems = problems_for(**changes)
    assert len(problems) == 1
    assert expected in problems[0]


FILES = {"b.wav": "sha256:" + "2" * 64, "LICENSE": "sha256:" + "1" * 64}
LIST = "sha256:" + sha256(f"{'1' * 64}  LICENSE\n{'2' * 64}  b.wav\n".encode()).hexdigest()


def test_source_of_many_files():
    assert problems_for(files=FILES, checksum=LIST) == []
    assert problems_for(files=FILES) == ["Example set: checksum does not fit the list of files"]
    assert "b.wav needs" in problems_for(files=FILES | {"b.wav": "sha256:12"}, checksum=LIST)[0]
    assert problems_for(files={}) == ["Example set: files must map a path to a checksum"]


def test_license_name_that_contains_nc_letters_passes():
    assert problems_for(license="NCSA") == []


def test_duplicate_names_are_reported():
    assert check_manifest({"sources": [VALID, VALID]}) == ["Example set: name is used twice"]


@pytest.mark.parametrize("manifest", [None, [], {}, {"sources": []}, {"sources": None}, {"source": [VALID]}])
def test_wrong_structure_is_reported(manifest):
    assert len(check_manifest(manifest)) == 1


@pytest.mark.parametrize(
    "changes", [{"license": None}, {"commercial_use": False}], ids=["no license", "not commercial"]
)
def test_command_exits_with_an_error(tmp_path, capsys, changes):
    path = tmp_path / "manifest.yaml"
    path.write_text(yaml.safe_dump({"sources": [VALID | changes]}), encoding="utf-8")
    assert main([str(path)]) == 1
    assert "FAIL Example set" in capsys.readouterr().err


def test_command_exits_with_an_error_when_the_file_is_missing(tmp_path):
    assert main([str(tmp_path / "missing.yaml")]) == 1
