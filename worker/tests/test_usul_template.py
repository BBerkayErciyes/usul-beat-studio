import copy
import json

import pytest

from usul_worker.config import REPO_ROOT
from usul_worker.usul_template import UsulTemplateError, load_template, validate_template

SCHEMA_PATH = REPO_ROOT / "usul" / "schema" / "usul-template.v1.schema.json"
TEMPLATES = sorted((REPO_ROOT / "usul" / "templates").glob("*.yaml"))
SCHEMA = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


@pytest.fixture
def template():
    return copy.deepcopy(
        load_template(REPO_ROOT / "usul" / "templates" / "example-9-8-2223.yaml", SCHEMA_PATH)
    )


@pytest.mark.parametrize("path", TEMPLATES, ids=lambda path: path.stem)
def test_repository_templates_are_valid(path):
    load_template(path, SCHEMA_PATH)


def test_example_is_not_marked_as_verified(template):
    assert template["verified_by_musician"] is False


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ({"grouping": [2, 2, 2, 2]}, "does not add up to 9"),
        ({"steps": 16}, "not a multiple of 9"),
        ({"strokes": [{"step": 18, "stroke": "dum"}]}, "outside the bar"),
        ({"strokes": [{"step": 0, "stroke": "dum"}, {"step": 0, "stroke": "dum"}]}, "listed twice"),
        ({"strokes": [{"step": 0, "stroke": "boom"}]}, "is not one of"),
        ({"source": ""}, "$.source"),
        ({"verified_by_musician": "no"}, "$.verified_by_musician"),
    ],
)
def test_broken_template_is_reported(template, change, expected):
    problems = validate_template(template | change, SCHEMA)
    assert len(problems) == 1
    assert expected in problems[0]


def test_loading_a_broken_file_names_the_file(tmp_path):
    path = tmp_path / "broken.yaml"
    path.write_text("name: only a name\n", encoding="utf-8")
    with pytest.raises(UsulTemplateError, match=r"broken\.yaml"):
        load_template(path, SCHEMA_PATH)
