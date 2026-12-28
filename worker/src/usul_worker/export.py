"""Turns a beat into the content of its MIDI, WAV and metadata files, and writes them."""

import hashlib
from dataclasses import dataclass
from pathlib import Path

from usul_worker.beat.model import Beat
from usul_worker.description import KitName, beat_file
from usul_worker.midi import write_midi
from usul_worker.sampler import Sampler
from usul_worker.wav import encode_wav


@dataclass(frozen=True, slots=True)
class BeatFiles:
    midi: Path
    wav: Path
    metadata: Path


@dataclass(frozen=True, slots=True)
class EncodedBeat:
    midi: bytes
    wav: bytes
    metadata: bytes


def encode_beat(beat: Beat, sampler: Sampler) -> EncodedBeat:
    """The command line and the worker both use this, so equal input gives equal files."""
    midi = write_midi(beat)
    wav = encode_wav(sampler.render(beat))
    kit = KitName(sampler.kit.name, sampler.kit.version, sampler.kit.sha256)
    text = beat_file(beat, kit, midi, hashlib.sha256(wav).hexdigest())
    return EncodedBeat(midi, wav, text.encode("utf-8"))


def export_beat(beat: Beat, sampler: Sampler, directory: Path, name: str) -> BeatFiles:
    encoded = encode_beat(beat, sampler)
    directory.mkdir(parents=True, exist_ok=True)
    files = BeatFiles(directory / f"{name}.mid", directory / f"{name}.wav", directory / f"{name}.json")
    files.midi.write_bytes(encoded.midi)
    files.wav.write_bytes(encoded.wav)
    files.metadata.write_bytes(encoded.metadata)
    return files
