"""Runs the shared examples in contracts/ against the shared schemas. The backend does the same."""

import json

import pytest
from beats import make_beat
from jsonschema import Draft202012Validator

from usul_worker.beat.model import BARS, GENERATOR_VERSION
from usul_worker.config import REPO_ROOT

CONTRACTS = REPO_ROOT / "contracts"
MESSAGES = [
    "beat.job.requested.v1",
    "beat.job.requested.v2",
    "beat.job.progressed.v1",
    "beat.job.completed.v1",
    "beat.job.failed.v1",
]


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
        MESSAGES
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


def test_beat_parameters_fit_the_request():
    """v1 has no field for density, variation, groove and tempo unit. See docs/design/phase-1-generator.md."""
    beat = make_beat(bpm=110, unit="quarter")
    message = load(CONTRACTS / "examples" / "beat.job.requested.v1" / "valid" / "minimal.json")
    message["payload"] = {
        "usulId": beat.parameters.usul_id,
        "bpm": int(beat.parameters.tempo.quarter_bpm),
        "bars": BARS,
        "seed": beat.parameters.seed,
        "modelVersion": GENERATOR_VERSION,
    }
    assert list(validator("beat.job.requested.v1").iter_errors(message)) == []
    message["payload"]["density"] = beat.parameters.density
    assert len(list(validator("beat.job.requested.v1").iter_errors(message))) == 1
