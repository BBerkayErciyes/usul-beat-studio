"""Makes worker/sounds/draft/ from the CC0 files in data/manifest.yaml.

    uv run --group kits python tools/build_sound_set.py

Downloads the files to data/raw/sounds/ (git ignored) unless they are there, and checks every checksum. Each
sound is resampled to 44100 Hz if needed, cut at its start, ended with a fade and brought to the same peak.
The level of a sound in a beat is set by the engine, not by the file. See
docs/design/rap-beat-maker.md and docs/adr/0016.
"""

import hashlib
import sys
from dataclasses import dataclass
from io import BytesIO
from urllib.parse import quote
from urllib.request import urlopen

import numpy as np
import soundfile
import yaml

from usul_worker.config import REPO_ROOT
from usul_worker.wav import SAMPLE_RATE, encode_wav

RAW = REPO_ROOT / "data" / "raw" / "sounds"
TARGET = REPO_ROOT / "worker" / "sounds" / "draft"

SONIC_PI = "Sonic Pi samples (CC0 drum and percussion one-shots)"
VCSL = "Versilian Community Sample Library (claps and grand piano)"
BASES = {
    SONIC_PI: "https://raw.githubusercontent.com/sonic-pi-net/sonic-pi/308b0d89a9dfd7d02c2af66319b744ef3b310a7b/",
    VCSL: "https://raw.githubusercontent.com/sgossner/VCSL/7f9e4b50cf48d03092cbcb8091c77bc67cd81409/",
}
LICENSES = {SONIC_PI: ("etc/samples/README.md", "SONIC-PI-README.md"), VCSL: ("LICENSE", "LICENSE.txt")}

PEAK = 0.97
BEFORE_ONSET = round(0.001 * SAMPLE_RATE)


@dataclass(frozen=True)
class Source:
    entry: str
    path: str
    mono: bool = False
    seconds: float | None = None
    fade: float = 0.005


def _drum(name: str, *, mono: bool = False) -> Source:
    return Source(SONIC_PI, f"etc/samples/{name}.flac", mono)


def _piano(note: str) -> Source:
    path = f"Chordophones/Zithers/Grand Piano, Steinway B/NoSus/JHPiano_NoSus_Close_{note}_vl2_rr1.wav"
    return Source(VCSL, path, seconds=3.5, fade=0.8)


SOUNDS: dict[str, Source] = {
    "kick-round": _drum("bd_haus", mono=True),
    "kick-heavy": _drum("bd_zome", mono=True),
    "snare-dry": _drum("sn_dolf"),
    "snare-bright": _drum("sn_dub"),
    "snap": _drum("perc_snap2"),
    "clap-1": Source(VCSL, "Idiophones/Struck Idiophones/Claps/Clap_rr1.wav"),
    "clap-2": Source(VCSL, "Idiophones/Struck Idiophones/Claps/Clap_rr3.wav"),
    "hat-short": _drum("hat_star"),
    "hat-bright": _drum("hat_gem"),
    "hat-open-modular": _drum("hat_mess"),
    "hat-open-closing": _drum("hat_cats"),
    "crash": _drum("drum_splash_hard"),
    "glitch-1": _drum("glitch_perc3"),
    "glitch-2": _drum("glitch_perc4"),
    "glitch-3": _drum("glitch_perc5"),
    "piano-C4": _piano("C4"),
    "piano-E4": _piano("E4"),
    "piano-G#4": _piano("G#4"),
    "piano-C5": _piano("C5"),
    "piano-E5": _piano("E5"),
}


def source_files() -> dict[str, bytes]:
    """Every file of the two manifest entries, with a correct checksum, by entry name and path."""
    manifest = yaml.safe_load((REPO_ROOT / "data" / "manifest.yaml").read_text(encoding="utf-8"))
    result = {}
    for entry in manifest["sources"]:
        if entry["name"] not in BASES:
            continue
        for name, checksum in entry["files"].items():
            path = RAW / ("sonic-pi" if entry["name"] == SONIC_PI else "vcsl") / name
            if not path.is_file():
                path.parent.mkdir(parents=True, exist_ok=True)
                with urlopen(BASES[entry["name"]] + quote(name), timeout=60) as response:
                    path.write_bytes(response.read())
            content = path.read_bytes()
            if "sha256:" + hashlib.sha256(content).hexdigest() != checksum:
                raise SystemExit(f"{path} does not have the checksum of the manifest")
            result[f"{entry['name']}:{name}"] = content
    return result


def resampled(samples: np.ndarray, rate: int) -> np.ndarray:
    """48000 to 44100 Hz, exact for a band limited sound. Silence around it takes the ringing."""
    before = 480
    old = -(-(len(samples) + 10 * before) // 160) * 160
    new = old * 147 // 160
    padded = np.zeros((old, samples.shape[1]))
    padded[before : before + len(samples)] = samples
    spectrum = np.fft.rfft(padded, axis=0)[: new // 2 + 1]
    return np.fft.irfft(spectrum, new, axis=0) * new / old


def prepared(content: bytes, source: Source) -> np.ndarray:
    """Frames x channels."""
    samples, rate = soundfile.read(BytesIO(content), always_2d=True)
    if rate == 48_000:
        samples = resampled(samples, rate)
    elif rate != SAMPLE_RATE:
        raise SystemExit(f"{source.path} has the unknown sample rate {rate}")
    if source.mono:
        samples = samples.mean(axis=1, keepdims=True)
    samples = samples - samples[-SAMPLE_RATE // 100 :].mean(axis=0)
    level = np.abs(samples).max(axis=1)
    onset = int(np.flatnonzero(level >= 0.02 * level.max())[0])
    samples = samples[max(onset - BEFORE_ONSET, 0) :]
    if source.seconds:
        samples = samples[: round(source.seconds * SAMPLE_RATE)]
    else:
        heard = np.flatnonzero(np.abs(samples).max(axis=1) > 0.001 * level.max())
        samples = samples[: heard[-1] + 1]
    samples = samples.copy()
    start = min(BEFORE_ONSET // 2, len(samples))
    samples[:start] *= np.linspace(0, 1, start)[:, None]
    fade = min(round(source.fade * SAMPLE_RATE), len(samples))
    samples[-fade:] *= ((1 + np.cos(np.linspace(0, np.pi, fade))) / 2)[:, None]
    return samples * (PEAK / np.abs(samples).max())


def main() -> int:
    files = source_files()
    TARGET.mkdir(parents=True, exist_ok=True)
    for old in TARGET.glob("*.wav"):
        old.unlink()
    for name, source in SOUNDS.items():
        samples = prepared(files[f"{source.entry}:{source.path}"], source)
        (TARGET / f"{name}.wav").write_bytes(encode_wav(samples))
    for entry, (path, name) in LICENSES.items():
        text = files[f"{entry}:{path}"].decode("utf-8").replace("\r\n", "\n")
        (TARGET / name).write_text(text, encoding="utf-8", newline="\n")
    size = sum(path.stat().st_size for path in TARGET.iterdir())
    print(f"{TARGET}: {len(SOUNDS)} sounds, {size / 1024 / 1024:.2f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
