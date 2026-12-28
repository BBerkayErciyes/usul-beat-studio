"""One job from request to stored files. Knows neither the message broker nor the storage library."""

import logging
from collections.abc import Callable, Mapping
from dataclasses import replace
from typing import Protocol

from usul_worker import metrics
from usul_worker.beat.edit import edited_beat
from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.model import GENERATOR_VERSION, Beat, MixPreset, ParameterError, Usul
from usul_worker.catalog import CatalogError, catalog
from usul_worker.export import EncodedBeat, encode_beat
from usul_worker.kit import Kit
from usul_worker.messages import Event, JobRequest, StoredBeat, completed, progressed
from usul_worker.sampler import Sampler
from usul_worker.usul_template import UsulTemplateError, load_usul, playable_usuls

LOG = logging.getLogger(__name__)

GROOVE_MODEL = "rule-based"  # Part of rule-v1.


class JobError(Exception):
    """The job failed. The text goes into an event, so it names no host, path or library."""

    def __init__(self, code: str, text: str, *, transient: bool = False) -> None:
        super().__init__(text)
        self.code = code
        self.transient = transient


class BeatStore(Protocol):
    """Raises a transient JobError when the storage does not answer."""

    def find(self, job_id: str) -> StoredBeat | None:
        """The files of a job that was already completed."""
        ...

    def save(self, job_id: str, beat: EncodedBeat) -> StoredBeat: ...

    def keep_kit(self, kit: Kit) -> None:
        """Store the sounds for the browser unless they are there already."""
        ...

    def keep_kit_list(self, kits: Mapping[str, Kit]) -> None:
        """Store all kits, and then which files belong to which id."""
        ...


class JobProcessor:
    def __init__(
        self, store: BeatStore, sampler_for: Callable[[str], Sampler], publish: Callable[[Event], None]
    ) -> None:
        self._store = store
        self._sampler_for = sampler_for
        self._publish = publish

    def process(self, request: JobRequest, attempt: int) -> None:
        """Returns after the broker has confirmed the completed event."""
        stored = self._store.find(request.job_id)
        if stored:
            LOG.info("Files exist already, sending the result again")
        else:
            if request.edit is None:
                self._publish(progressed(request.job_id, "GENERATING", attempt))
            beat = self._beat(request)
            self._publish(progressed(request.job_id, "RENDERING", attempt))
            sampler, encoded = self._render(beat, request.kit)
            # Before the beat, so whoever can read a beat can also read the sounds it was made with.
            self._store.keep_kit(sampler.kit)
            stored = self._store.save(request.job_id, encoded)
        self._publish(completed(request, stored))

    @staticmethod
    def _beat(request: JobRequest) -> Beat:
        if request.model_version != GENERATOR_VERSION:
            raise JobError(
                "INVALID_REQUEST", f"this worker is {GENERATOR_VERSION}, not the requested version"
            )
        if request.usul_id not in playable_usuls():
            raise JobError("UNKNOWN_USUL", "no playable template with this id")
        try:
            usul, parameters = load_usul(request.usul_id), request.parameters()
            preset = _preset(usul, request)
            if edit := request.edit:
                return edited_beat(
                    usul, parameters, GROOVE_MODEL, list(edit.events), edit.mix, edit.parent_job_id, preset
                )
            return replace(generate_beat(usul, parameters, GROOVE_MODELS[GROOVE_MODEL]), preset=preset)
        except (ParameterError, CatalogError) as error:
            raise JobError("INVALID_REQUEST", str(error)) from error
        except UsulTemplateError as error:
            raise JobError("GENERATION_FAILED", "the template is not valid") from error
        except (OSError, MemoryError) as error:
            raise JobError("INTERNAL_ERROR", "system error while generating", transient=True) from error
        except Exception as error:
            raise JobError("GENERATION_FAILED", "the generator failed") from error

    def _render(self, beat: Beat, kit: str) -> tuple[Sampler, EncodedBeat]:
        try:
            sampler = self._sampler_for(kit)
            with metrics.RENDER_SECONDS.time():
                return sampler, encode_beat(beat, sampler)
        except (OSError, MemoryError) as error:
            raise JobError("INTERNAL_ERROR", "system error while rendering", transient=True) from error
        except Exception as error:
            raise JobError("RENDERING_FAILED", "the renderer failed") from error


def _preset(usul: Usul, request: JobRequest) -> MixPreset | None:
    if request.kit not in catalog().kits:
        raise CatalogError("there is no kit with this id")
    if request.mix_preset is None:
        return None
    if not catalog().allows(usul, request.kit):
        raise CatalogError("this beat cannot have a mix preset")
    return catalog().preset(request.mix_preset)
