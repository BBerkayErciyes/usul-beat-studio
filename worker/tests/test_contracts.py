"""Runs the shared examples in contracts/ against the shared schemas. The backend does the same."""

import json

import pytest
from jsonschema import Draft202012Validator

from usul_worker.config import REPO_ROOT

CONTRACTS = REPO_ROOT / "contracts"
MESSAGES = [
    "beat.job.requested.v1",
    "beat.job.requested.v2",
    "beat.job.requested.v3",
    "beat.job.requested.v4",
    "beat.job.requested.v5",
    "beat.job.completed.v2",
    "beat.job.requested.v6",
    "beat.job.requested.v7",
    "beat.job.requested.v8",
    "beat.job.previewed.v1",
    "beat.job.completed.v3",
    "beat.stems.requested.v1",
    "beat.stems.requested.v2",
    "beat.stems.requested.v3",
    "beat.stems.finished.v1",
    "beat.job.progressed.v1",
    "beat.job.completed.v1",
    "beat.job.failed.v1",
    "beat.render.requested.v1",
    "beat.render.requested.v2",
    "beat.render.requested.v3",
    "beat.render.requested.v4",
    "beat.stems.requested.v4",
]
# Not messages. test_edit.py checks real files against the newest one.
FILES = [f"beat.file.v{version}" for version in range(2, 10)]


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def validator(message):
    schema = load(CONTRACTS / "schemas" / f"{message}.schema.json")
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, format_checker=Draft202012Validator.FORMAT_CHECKER)


def examples(kind):
    paths = sorted((CONTRACTS / "examples").glob(f"*/{kind}/*.json"))
    return [pytest.param(path, id=f"{path.parts[-3]}/{path.stem}") for path in paths]


def test_every_schema_has_examples():
    assert sorted(p.name.removesuffix(".schema.json") for p in (CONTRACTS / "schemas").iterdir()) == sorted(
        MESSAGES + FILES
    )
    for message in MESSAGES:
        for kind in ("valid", "invalid"):
            assert list((CONTRACTS / "examples" / message / kind).glob("*.json")), f"{message} has no {kind}"


@pytest.mark.parametrize("path", examples("valid"))
def test_valid_example_is_accepted(path):
    assert [error.message for error in validator(path.parts[-3]).iter_errors(load(path))] == []


@pytest.mark.parametrize("path", examples("invalid"))
def test_invalid_example_is_rejected_for_one_reason(path):
    assert len(list(validator(path.parts[-3]).iter_errors(load(path)))) == 1
