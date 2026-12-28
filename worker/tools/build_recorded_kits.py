"""Makes worker/recorded/ from the darbuka recordings in data/manifest.yaml.

    uv run --group kits python tools/build_recorded_kits.py

Downloads the files to data/raw/ (git ignored) unless they are there, and checks every checksum. The same
sources give the same files. Steps and reasons: docs/design/recorded-kits.md.
"""

import hashlib
import sys
from dataclasses import dataclass
from urllib.parse import quote
from urllib.request import urlopen

import numpy as np
import soundfile
import yaml

from usul_worker.config import REPO_ROOT
from usul_worker.filters import low_pass
from usul_worker.loudness import hit_loudness
from usul_worker.wav import SAMPLE_RATE, encode_wav_16

RAW = REPO_ROOT / "data" / "raw"
RECORDED = REPO_ROOT / "worker" / "recorded"

ONSET = 66  # Frames before the point where a stroke reaches a tenth of its peak: 1.5 ms.
FADE_IN = 22
FADE_OUT = round(0.04 * SAMPLE_RATE)
END_DB = -50  # A take ends where its level stays below this, compared with its loudest 10 ms.
PEAK = 0.7  # Of the sharpest take of a stroke. Leaves room for the gain of a filtered layer.

# Loudness of one stroke at velocity 127 in LUFS. The average of synth-basic and synth-metal, so that all kits
# have the same level and the same balance.
TARGETS = {"dum": -12.0, "tek": -17.5, "ka": -19.2}
# Highest peak of a take at velocity 127 in dB. The strokes of darbuka-dry have peaks of up to 1.6 ms that are
# far above this. A beat is brought to its peak at the end, so they would make every beat 3 to 6 LU quieter.
# The takes of darbuka-deep are below it as they are.
CEILING = 2.0
PANS = {"dum": 0.0, "tek": 0.12, "ka": -0.12}
SOFT = 74  # Fillers are at 52 to 69, "normal" in the editor is 80, main strokes start at 96.


@dataclass(frozen=True)
class Layer:
    max_velocity: int
    takes: tuple[str, ...]
    low_pass: float | None = None


@dataclass(frozen=True)
class Recorded:
    id: str
    title: str
    manifest: str  # Start of the name in data/manifest.yaml.
    base: str  # Address of the raw files at the pinned commit.
    channel: int
    takes: dict[str, str]  # Name in the kit: name in the source.
    layers: dict[str, tuple[Layer, ...]]


def _dry() -> Recorded:
    dum = {f"dum-{i}": f"samples/Darbuka/doom_01_{i:02}.flac" for i in range(1, 13)}
    tek = {f"tek-{i}": f"samples/Darbuka/tak_02_{i:02}.flac" for i in range(1, 8)}
    # The ka starts in the middle of the list, so a tek and the ka after it are rarely the same recording.
    ka = (*list(tek)[3:], *list(tek)[:3])
    return Recorded(
        "darbuka-dry",
        "FreePats World Percussion",
        "FreePats World Percussion",
        "https://raw.githubusercontent.com/freepats/world-percussion/e54eb2912a0d6d4444ab205d52f778e27da0fc96/",
        0,
        dum | tek,
        {
            "dum": (Layer(SOFT, tuple(dum), 700), Layer(127, tuple(dum))),
            "tek": (Layer(SOFT, tuple(tek), 2500), Layer(127, tuple(tek))),
            "ka": (Layer(SOFT, ka, 1400), Layer(127, ka, 1800)),
        },
    )


def _deep() -> Recorded:
    folder = "Membranophones/Struck Membranophones/Darbuka"
    takes = {
        f"{stroke}-{level}-{take}": f"{folder}/Darbuka_{number}_hit_vl{layer}_rr{take}.wav"
        for stroke, number in (("dum", 1), ("tek", 2))
        for layer, level in ((1, "soft"), (2, "strong"))
        for take in (1, 2)
    }
    return Recorded(
        "darbuka-deep",
        "Versilian Community Sample Library",
        "Versilian Community Sample Library",
        "https://raw.githubusercontent.com/sgossner/VCSL/7f9e4b50cf48d03092cbcb8091c77bc67cd81409/",
        # The two microphones are far apart. For the tek they have opposite phases at some frequencies, so
        # their sum is thin. The right one has more of the tek and no rumble.
        1,
        takes,
        {
            "dum": (Layer(SOFT, ("dum-soft-1", "dum-soft-2")), Layer(127, ("dum-strong-1", "dum-strong-2"))),
            "tek": (Layer(SOFT, ("tek-soft-1", "tek-soft-2")), Layer(127, ("tek-strong-1", "tek-strong-2"))),
            "ka": (
                Layer(SOFT, ("tek-soft-2", "tek-soft-1"), 1800),
                Layer(127, ("tek-strong-2", "tek-strong-1"), 1800),
            ),
        },
    )


KITS = (_dry(), _deep())


def sources(kit: Recorded) -> dict[str, bytes]:
    """Every file of the manifest entry, with a correct checksum."""
    manifest = yaml.safe_load((REPO_ROOT / "data" / "manifest.yaml").read_text(encoding="utf-8"))
    entry = next(each for each in manifest["sources"] if each["name"].startswith(kit.manifest))
    result = {}
    for name, checksum in entry["files"].items():
        path = RAW / kit.id / name
        if not path.is_file():
            path.parent.mkdir(parents=True, exist_ok=True)
            with urlopen(kit.base + quote(name), timeout=60) as response:
                path.write_bytes(response.read())
        result[name] = path.read_bytes()
        if "sha256:" + hashlib.sha256(result[name]).hexdigest() != checksum:
            raise SystemExit(f"{path} does not have the checksum of the manifest")
    return result


def resampled(samples: np.ndarray, rate: int) -> np.ndarray:
    """Exact for a band limited sound. Silence around it takes the ringing of the filter."""
    if rate == SAMPLE_RATE:
        return samples
    if rate != 48_000:
        raise SystemExit(f"unknown sample rate {rate}")
    before = 480
    old = -(-(len(samples) + 10 * before) // 160) * 160
    new = old * 147 // 160
    padded = np.zeros(old)
    padded[before : before + len(samples)] = samples
    return np.fft.irfft(np.fft.rfft(padded)[: new // 2 + 1], new) * new / old


def cut(samples: np.ndarray) -> np.ndarray:
    """Puts the onset at the frame ONSET and ends the take with a short fade."""
    samples = samples - samples[-SAMPLE_RATE // 50 :].mean()
    level = np.abs(samples)
    onset = int(np.flatnonzero(level >= 0.1 * level.max())[0])
    samples = np.concatenate([np.zeros(ONSET), samples])[onset:]
    window = SAMPLE_RATE // 100
    envelope = np.sqrt(np.convolve(samples**2, np.ones(window) / window, "same"))
    end = int(np.flatnonzero(envelope > envelope.max() * 10 ** (END_DB / 20))[-1]) + FADE_OUT
    samples = samples[: min(end, len(samples))].copy()
    samples[:FADE_IN] *= (1 - np.cos(np.linspace(0, np.pi, FADE_IN))) / 2
    samples[-FADE_OUT:] *= (1 + np.cos(np.linspace(0, np.pi, FADE_OUT))) / 2
    return samples


def limited(samples: np.ndarray, ceiling: float) -> np.ndarray:
    """Turns the peaks down, with a gain that moves smoothly over 0.75 ms on both sides."""
    reach = 33
    needed = np.minimum(1, ceiling / np.maximum(np.abs(samples), 1e-9))
    padded = np.pad(needed, 2 * reach, constant_values=1)
    lowest = np.lib.stride_tricks.sliding_window_view(padded, 2 * reach + 1).min(axis=1)
    window = np.hanning(2 * reach + 3)[1:-1]
    return samples * np.minimum(1, np.convolve(lowest, window / window.sum(), "valid"))


def matched(samples: np.ndarray, target: float) -> np.ndarray:
    """A loudness of 0 LUFS, with no peak above CEILING once the stroke is at its target."""
    ceiling = 10 ** ((CEILING - target) / 20)
    for _ in range(4):  # Less peak is also a little less loudness.
        samples = samples * 10 ** (-loud(samples) / 20)
        if np.abs(samples).max() > ceiling:
            samples = limited(samples, ceiling)
    return samples


def loud(samples: np.ndarray, frequency: float | None = None) -> float:
    stereo = np.repeat(samples[:, None], 2, axis=1)
    return hit_loudness(low_pass(stereo, frequency) if frequency else stereo)


def build(kit: Recorded) -> None:
    files = sources(kit)
    takes = {}
    for name, source in kit.takes.items():
        path = RAW / kit.id / source
        samples, rate = soundfile.read(path, always_2d=True)
        takes[name] = cut(resampled(samples[:, kit.channel], rate))

    # The same loudness for every take of a stroke.
    for stroke in ("dum", "tek"):
        names = [name for name in takes if name.startswith(stroke)]
        for name in names:
            takes[name] = matched(takes[name], TARGETS[stroke])
        peak = max(np.abs(takes[name]).max() for name in names)
        for name in names:
            takes[name] *= PEAK / peak

    sounds = {}
    for stroke, layers in kit.layers.items():
        plain = np.mean([loud(takes[name]) for name in layers[-1].takes])
        described = []
        for layer in layers:
            entry = {"max_velocity": layer.max_velocity}
            if layer.low_pass:
                # What the filter takes away comes back, so the volume of a stroke follows from its velocity.
                filtered = np.mean([loud(takes[name], layer.low_pass) for name in layer.takes])
                entry |= {"low_pass_hz": layer.low_pass, "gain_db": round(float(plain - filtered), 1)}
            described.append(entry | {"files": [f"{name}.wav" for name in layer.takes]})
        gain = round(float(TARGETS[stroke] - plain), 1)
        sounds[stroke] = {"gain_db": gain, "pan": PANS[stroke], "layers": described}

    directory = RECORDED / kit.id
    directory.mkdir(parents=True, exist_ok=True)
    for old in directory.glob("*.wav"):
        old.unlink()
    for name, samples in takes.items():
        (directory / f"{name}.wav").write_bytes(encode_wav_16(samples))
    license_name = next(name for name in files if name.startswith("LICENSE"))
    text = files[license_name].decode("utf-8").replace("\r\n", "\n")
    (directory / "LICENSE.txt").write_text(text, encoding="utf-8", newline="\n")
    description = {
        "format_version": 2,
        "name": kit.id,
        "version": "1",
        "source": f"{kit.title}, CC0 1.0, see data/manifest.yaml. Made by tools/build_recorded_kits.py.",
        "onset_frames": ONSET,
        "sounds": sounds,
    }
    (directory / "kit.yaml").write_text(
        yaml.safe_dump(description, sort_keys=False, width=110), encoding="utf-8", newline="\n"
    )
    size = sum(path.stat().st_size for path in directory.iterdir())
    print(f"{directory}: {len(takes)} recordings, {size / 1024:.0f} KB")


def main() -> int:
    for kit in KITS:
        build(kit)
    return 0


if __name__ == "__main__":
    sys.exit(main())
