import copy
import json

import pytest

from usul_worker.config import REPO_ROOT
from usul_worker.usul_template import (
    UsulTemplateError,
    load_template,
    load_usul,
    playable_usuls,
    validate_template,
)

SCHEMA_PATH = REPO_ROOT / "usul" / "schema" / "usul-template.v1.schema.json"
TEMPLATES = sorted((REPO_ROOT / "usul" / "templates").glob("*.yaml"))
SCHEMA = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
SCHEMA_V2 = json.loads(
    (REPO_ROOT / "usul" / "schema" / "usul-template.v2.schema.json").read_text(encoding="utf-8")
)


@pytest.fixture
def template():
    return copy.deepcopy(
        load_template(REPO_ROOT / "usul" / "templates" / "example-9-8-2223.yaml", SCHEMA_PATH)
    )


@pytest.mark.parametrize("path", TEMPLATES, ids=lambda path: path.stem)
def test_repository_templates_are_valid(path):
    load_template(path)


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


# The same bar on a grid of 15 ticks per step, which cannot be divided by two.
ANCHORS_ON_144_STEPS = [{"step": step, "stroke": "dum"} for step in (0, 32, 64, 96)]


@pytest.fixture
def playable():
    return copy.deepcopy(load_template(REPO_ROOT / "usul" / "templates" / "roman-9-8-2223.yaml"))


def test_playable_templates_are_documented_and_not_marked_as_verified():
    assert playable_usuls() == ["darbuka-4-4-maqsum", "roman-9-8-2223"]
    for usul_id in playable_usuls():
        template = load_template(REPO_ROOT / "usul" / "templates" / f"{usul_id}.yaml")
        # Only the owner of the repository changes this, after a musician has checked the pattern.
        assert template["verified_by_musician"] is False
        assert len([source for source in template["sources"] if "url" in source]) >= 2


def test_roman_template_is_read_correctly():
    usul = load_usul("roman-9-8-2223")
    assert usul.meter == (9, 8)
    assert usul.grouping == (2, 2, 2, 3)
    assert (usul.bar_ticks, usul.step_ticks) == (2160, 120)
    assert [group.start for group in usul.group_ticks] == [0, 480, 960, 1440]
    # Counts 1, 3, 5, 7 and 8 of nine eighth notes.
    assert [(anchor.step // 2 + 1, anchor.stroke.value) for anchor in usul.anchors] == [
        (1, "dum"),
        (3, "dum"),
        (5, "tek"),
        (7, "tek"),
        (8, "tek"),
    ]


def test_darbuka_template_is_read_correctly():
    usul = load_usul("darbuka-4-4-maqsum")
    assert (usul.meter, usul.bar_ticks, usul.step_ticks) == ((4, 4), 1920, 120)
    # D T . T D . T . in eighth notes.
    assert [(anchor.step // 2, anchor.stroke.value) for anchor in usul.anchors] == [
        (0, "dum"),
        (1, "tek"),
        (3, "tek"),
        (4, "dum"),
        (6, "tek"),
    ]


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ({"grouping": [2, 1, 3, 3]}, "the group that starts on beat 4 has no anchor"),
        ({"optional": [{"step": 0, "stroke": "ka", "density": 0.5}]}, "listed twice on step 0"),
        ({"optional": [{"step": 18, "stroke": "ka", "density": 0.5}]}, "outside the bar"),
        ({"optional": [{"step": 1, "stroke": "ka", "density": 0}]}, "$.optional[0].density"),
        ({"tempo": {"unit": "quarter", "min": 200, "max": 100}}, "min is higher than"),
        ({"tempo": {"min": 60, "max": 100}}, "'unit' is a required property"),
        ({"fills": {"short": {"from": 8, "to": 12}, "big": {"from": 8, "to": 12}}}, "too few free steps"),
        ({"fills": {"short": {"from": 8, "to": 8}, "big": {"from": 2, "to": 12}}}, "short is empty"),
        ({"steps": 144, "anchors": ANCHORS_ON_144_STEPS, "optional": []}, "even number of ticks"),
        ({"sources": []}, "$.sources"),
        ({"strokes": []}, "Additional properties"),
    ],
)
def test_broken_playable_template_is_reported(playable, change, expected):
    problems = validate_template(playable | change, SCHEMA_V2)
    assert len(problems) == 1
    assert expected in problems[0]


def test_a_file_that_is_not_yaml_is_reported(tmp_path):
    (tmp_path / "broken.yaml").write_text("name: [", encoding="utf-8")
    with pytest.raises(UsulTemplateError, match=r"broken\.yaml"):
        load_usul("broken", tmp_path)


def test_format_1_cannot_be_played():
    with pytest.raises(UsulTemplateError, match="cannot be played"):
        load_usul("example-9-8-2223")
