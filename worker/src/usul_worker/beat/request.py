"""From a request, as the contracts describe it, to the beat."""

from collections.abc import Mapping
from dataclasses import dataclass, replace
from typing import Any
from uuid import UUID

from usul_worker.beat.edit import edited_beat, track_of
from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.learned import STYLES, DrumModel
from usul_worker.beat.model import (
    Beat,
    BeatParameters,
    LearnedDrums,
    Mix,
    MixPreset,
    NoteEvent,
    ParameterError,
    Role,
    Stroke,
    StrokeMix,
    Tempo,
    TempoUnit,
    Usul,
)

GROOVE_MODEL = "rule-based"  # Part of rule-v1.
KIT_BEFORE = "synth-basic"  # For requests from before there was a choice.


@dataclass(frozen=True, slots=True)
class Edit:
    """An edited beat: render these events, generate nothing."""

    parent_job_id: str
    events: tuple[NoteEvent, ...]
    mix: Mix


@dataclass(frozen=True, slots=True)
class JobRequest:
    job_id: str
    usul_id: str
    tempo: Tempo
    seed: int
    density: float
    variation: float
    groove: float
    model_version: str
    kit: str
    mix_preset: str | None
    edit: Edit | None = None
    drums: LearnedDrums | None = None

    def parameters(self) -> BeatParameters:
        return BeatParameters(self.usul_id, self.tempo, self.seed, self.density, self.variation, self.groove)


def request_of(message: dict[str, Any], *, is_edit: bool) -> JobRequest:
    """Reads a message that fits its schema. Raises ParameterError for what a schema cannot say."""
    payload = message["payload"]
    request = JobRequest(
        job_id=str(UUID(message["jobId"])),
        usul_id=payload["usulId"],
        tempo=_tempo(payload["bpm"]),
        seed=int(payload["seed"]),
        density=payload["density"],
        variation=payload["variation"],
        groove=payload["groove"],
        model_version=payload["modelVersion"],
        kit=payload.get("kit", KIT_BEFORE),
        mix_preset=payload.get("mixPreset"),
        edit=_edit(payload) if is_edit else None,
        drums=_drums(payload.get("drums")),
    )
    request.parameters()
    return request


def beat_of(
    request: JobRequest,
    usul: Usul,
    preset: MixPreset | None,
    drum_models: Mapping[str, DrumModel] | None = None,
) -> Beat:
    """Generates the beat, or takes the events of an edited one. drum_models: by id, for learned drums."""
    parameters = request.parameters()
    if edit := request.edit:
        return edited_beat(
            usul,
            parameters,
            GROOVE_MODEL,
            list(edit.events),
            edit.mix,
            edit.parent_job_id,
            preset,
            request.drums,
        )
    learned = None
    if drums := request.drums:
        if not drum_models or drums.model not in drum_models:
            raise ParameterError(f"there is no drum model {drums.model}")
        learned = drums, drum_models[drums.model]
    return replace(generate_beat(usul, parameters, GROOVE_MODELS[GROOVE_MODEL], learned), preset=preset)


def _drums(values: dict[str, Any] | None) -> LearnedDrums | None:
    if values is None:
        return None
    if values["style"] not in STYLES:
        raise ParameterError(f"there is no drum style {values['style']}")
    return LearnedDrums(values["style"], values["model"])


def _edit(payload: dict[str, Any]) -> Edit:
    events = tuple(
        NoteEvent(
            grid_tick=int(event["gridTick"]),
            track=track_of(Stroke(event["stroke"])),
            stroke=Stroke(event["stroke"]),
            role=Role(event["role"]),
            velocity=int(event["velocity"]),
            offset=int(event["offset"]),
        )
        for event in payload["events"]
    )
    mix = Mix(
        float(payload["mix"]["darbukaSemitones"]),
        tuple(
            (
                Stroke(control["stroke"]),
                StrokeMix(float(control["gainDb"]), float(control["semitones"]), control["muted"]),
            )
            for control in payload["mix"]["strokes"]
        ),
    )
    return Edit(str(UUID(payload["parentJobId"])), events, mix)


def _tempo(quarter_bpm: float) -> Tempo:
    """The message counts quarter notes. A half value is a whole number of eighth notes."""
    if quarter_bpm == int(quarter_bpm):
        return Tempo(int(quarter_bpm), TempoUnit.QUARTER)
    return Tempo(int(quarter_bpm * 2), TempoUnit.EIGHTH)
