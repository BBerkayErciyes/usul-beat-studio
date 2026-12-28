"""Turns a playable template, already validated, into an usul."""

from typing import Any

from usul_worker.beat.model import Anchor, OptionalStroke, Stroke, Tempo, TempoUnit, Usul


def usul_of(usul_id: str, template: dict[str, Any]) -> Usul:
    unit = TempoUnit(template["tempo"]["unit"])
    fills = template["fills"]
    return Usul(
        id=usul_id,
        name=template["name"],
        version=template["version"],
        verified_by_musician=template["verified_by_musician"],
        meter=meter_of(template),
        grouping=tuple(template["grouping"]),
        steps=template["steps"],
        min_tempo=Tempo(template["tempo"]["min"], unit),
        max_tempo=Tempo(template["tempo"]["max"], unit),
        anchors=tuple(
            Anchor(entry["step"], Stroke(entry["stroke"]), entry.get("accent", False))
            for entry in sorted(template["anchors"], key=lambda entry: entry["step"])
        ),
        optional=tuple(
            OptionalStroke(entry["step"], Stroke(entry["stroke"]), float(entry["density"]))
            for entry in sorted(template["optional"], key=lambda entry: entry["step"])
        ),
        short_fill=range(fills["short"]["from"], fills["short"]["to"]),
        big_fill=range(fills["big"]["from"], fills["big"]["to"]),
    )


def meter_of(template: dict[str, Any]) -> tuple[int, int]:
    beats, note_value = template["meter"].split("/")
    return int(beats), int(note_value)
