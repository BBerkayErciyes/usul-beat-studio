"""Measurements of the sound test. They find faults. They say nothing about whether a loop sounds good."""

import numpy as np

from usul_worker.engine import dsp, mix, synth
from usul_worker.engine.dsp import SR
from usul_worker.engine.layers import BASS_DUCK, Studio
from usul_worker.sound_test import TAKES, Rendered, studio

LOW_HZ = 120
# Stems that are made of noise by design: a noise bed in any other stem is a fault.
NOISY_BY_DESIGN = ("kick", "snare", "hats", "percussion", "transitions")


def decibels(power: float, against: float = 1.0) -> float:
    return float(10 * np.log10(max(power, 1e-20) / max(against, 1e-20)))


def band(loop: np.ndarray, low: float, high: float) -> np.ndarray:
    """What lies between two frequencies, cut sharply. For measuring only."""
    spectrum = np.fft.rfft(dsp.extended(loop, 0, 0)[0], axis=0)
    size = dsp.fast_length(len(loop))
    frequency = np.fft.rfftfreq(size, 1 / SR)
    spectrum[(frequency < low) | (frequency >= high)] = 0
    return np.fft.irfft(spectrum, size, axis=0)[: len(loop)]


def seam(loop: np.ndarray) -> float:
    """The step at the loop point, against the step that 1 in 1000 steps inside the loop exceeds."""
    steps = np.abs(np.diff(loop, axis=0)).max(axis=1)
    return float(np.abs(loop[0] - loop[-1]).max() / max(np.quantile(steps, 0.999), 1e-9))


def levels(audio: np.ndarray) -> dict[str, float]:
    return {
        "lufs": round(mix.measured(audio), 2),
        "peak_db": round(float(20 * np.log10(np.abs(audio).max())), 2),
        "true_peak_db": round(float(20 * np.log10(dsp.true_peak(audio))), 2),
        "full_scale_samples": int((np.abs(audio) >= 0.9999).sum()),
        "dc": float(np.abs(audio.mean(axis=0)).max()),
        "seam": round(seam(audio), 3),
    }


def pitch_of(tone: np.ndarray) -> float:
    """The strongest frequency between 25 and 200 Hz."""
    size = 1 << 18
    spectrum = np.abs(np.fft.rfft(tone * np.hanning(len(tone)), size))
    low, high = int(25 * size / SR), int(200 * size / SR)
    at = low + int(np.argmax(spectrum[low:high]))
    before, here, after = np.log(spectrum[at - 1 : at + 2] + 1e-20)
    return float((at + 0.5 * (before - after) / (before - 2 * here + after)) * SR / size)


def tuning(room: Studio, stem: np.ndarray) -> tuple[int, float]:
    """How many 808 notes are long enough to measure, and the largest error among them in cents."""
    measured, worst = 0, 0.0
    for note in room.notes("808"):
        start, length = synth.span(note, room.per_tick)
        skip = dsp.frames(0.12 if note.slide else 0.04)
        part = stem[start + skip : start + min(length, dsp.frames(0.6)), 0]
        if len(part) < dsp.frames(0.14):
            continue
        measured += 1
        worst = max(worst, abs(1200 * np.log2(pitch_of(part) / synth.hz(note.pitch))))
    return measured, round(float(worst), 1)


def kick_and_bass(room: Studio, kick: np.ndarray, bass: np.ndarray) -> dict[str, float]:
    """The first 80 ms of every kick, below 120 Hz."""
    low_kick, low_bass = band(kick, 20, LOW_HZ), band(bass, 20, LOW_HZ)
    gain = dsp.duck(room.length, room.starts("kick"), **BASS_DUCK)[:, None]
    unducked = low_bass / gain
    with_duck, without, sums = [], [], []
    for start in room.starts("kick"):
        index = (start + np.arange(dsp.frames(0.08))) % room.length
        energy = float((low_kick[index] ** 2).sum())
        with_duck.append(decibels((low_bass[index] ** 2).sum(), energy))
        without.append(decibels((unducked[index] ** 2).sum(), energy))
        both = ((low_kick[index] + low_bass[index]) ** 2).sum()
        sums.append(decibels(both, energy + (low_bass[index] ** 2).sum()))
    return {
        "808_against_kick_db_median": round(float(np.median(with_duck)), 1),
        "808_against_kick_without_duck_db_median": round(float(np.median(without)), 1),
        "sum_against_parts_db_median": round(float(np.median(sums)), 1),
        "sum_against_parts_db_worst": round(float(min(sums)), 1),
    }


def balance(audio: np.ndarray) -> dict[str, float]:
    """The share of each band in the energy of the whole, in dB."""
    total = float((audio**2).sum())
    edges = (("sub_20_60", 20, 60), ("bass_60_120", 60, 120), ("low_mid_120_500", 120, 500))
    edges += (("mid_500_4k", 500, 4000), ("high_4k_up", 4000, SR / 2))
    return {name: round(decibels((band(audio, low, high) ** 2).sum(), total), 1) for name, low, high in edges}


def low_width(audio: np.ndarray) -> float:
    """The difference of the sides below 120 Hz against their sum, in dB. Very negative means mono."""
    low = band(audio, 20, LOW_HZ)
    return round(decibels(((low[:, 0] - low[:, 1]) ** 2).sum(), ((low[:, 0] + low[:, 1]) ** 2).sum()), 1)


def noise_beds(stem: np.ndarray) -> float:
    """The flattest octave from 1 to 14 kHz that holds more than 0.01 % of the energy, over the whole loop.

    Tones show as sharp lines and give a value near 0. White noise gives about 0.55.
    """
    mono = stem.mean(axis=1)
    power = np.abs(np.fft.rfft(mono)) ** 2 + 1e-30
    per_hz = len(mono) / SR
    worst = 0.0
    for low, high in ((1000, 2000), (2000, 4000), (4000, 8000), (8000, 14000)):
        octave = power[int(low * per_hz) : int(high * per_hz)]
        if octave.sum() > 1e-4 * power.sum():
            worst = max(worst, float(np.exp(np.log(octave).mean()) / octave.mean()))
    return round(worst, 3)


def check_take(rendered: Rendered, take_id: str) -> dict:
    room = studio(TAKES[take_id])
    main = rendered.files[TAKES[take_id].name]
    difference = {
        name: round(decibels(((audio - main) ** 2).mean(), (main**2).mean()), 1)
        for name, audio in rendered.files.items()
        if name in rendered.variant_stems
    }
    notes, cents = tuning(room, rendered.stems["808"])
    return {
        "files": {name: levels(audio) for name, audio in sorted(rendered.files.items())},
        "stem_seam_worst": round(max(seam(stem) for stem in rendered.stems.values()), 3),
        "stem_peak_db_worst": round(
            float(20 * np.log10(max(np.abs(s).max() for s in rendered.stems.values()))), 2
        ),
        "noise_flatness_of_pitched_stems": {
            name: noise_beds(stem) for name, stem in rendered.stems.items() if name not in NOISY_BY_DESIGN
        },
        "808_notes_measured": notes,
        "808_tuning_error_cents_worst": cents,
        "kick_and_808": kick_and_bass(room, rendered.stems["kick"], rendered.stems["808"]),
        "low_end_side_against_mid_db": low_width(main),
        "balance_db": balance(main),
        "variant_difference_from_main_db": difference,
    }


def report(results: dict[str, dict]) -> str:
    lines = [
        "Sound test, measurements. Made by usul-beat sound-test. Nobody has listened to these files.",
        "seam: step at the loop point / 99.9 % step inside the loop. Above 1 could be a click.",
        "",
    ]
    for take, values in results.items():
        lines.append(f"== {take}")
        header = f"{'file':18} {'LUFS':>7} {'peak':>6} {'true':>6} {'full':>5} {'DC':>8} {'seam':>6}"
        lines.append(header)
        for name, each in values["files"].items():
            lines.append(
                f"{name:18} {each['lufs']:7.2f} {each['peak_db']:6.2f} {each['true_peak_db']:6.2f}"
                f" {each['full_scale_samples']:5d} {each['dc']:8.5f} {each['seam']:6.3f}"
            )
        for key, value in values.items():
            if key != "files":
                lines.append(f"{key}: {value}")
        lines.append("")
    return "\n".join(lines)
