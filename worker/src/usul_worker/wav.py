"""PCM WAV files to and from float samples in the range -1 to 1."""

import wave
from io import BytesIO

import numpy as np

from usul_worker.beat.timing import SAMPLE_RATE

FULL_SCALE = 2**23 - 1


class WavError(ValueError):
    """The audio cannot be written or read."""


def encode_wav(samples: np.ndarray) -> bytes:
    """24 bit PCM. Rows are frames, columns are channels. Refuses audio that would clip."""
    if samples.ndim != 2:
        raise WavError(f"expected frames x channels, got the shape {samples.shape}")
    if not np.isfinite(samples).all():
        raise WavError("the audio has NaN or infinite samples")
    if samples.size and np.abs(samples).max() > 1:
        raise WavError("the audio would clip")

    numbers = np.rint(samples * FULL_SCALE).astype("<i4")
    # Each sample takes four bytes, little endian. The highest byte only repeats the sign.
    data = numbers.reshape(-1, 1).view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
    return _file(data, samples.shape[1], 3)


def encode_wav_16(samples: np.ndarray) -> bytes:
    """16 bit PCM, mono, for recordings that are kept in the repository."""
    if samples.ndim != 1 or np.abs(samples).max() > 1:
        raise WavError("expected mono samples from -1 to 1")
    return _file(np.rint(samples * (2**15 - 1)).astype("<i2").tobytes(), 1, 2)


def _file(data: bytes, channels: int, width: int) -> bytes:
    buffer = BytesIO()
    with wave.open(buffer, "wb") as file:
        file.setnchannels(channels)
        file.setsampwidth(width)
        file.setframerate(SAMPLE_RATE)
        file.writeframes(data)
    return buffer.getvalue()


def decode_wav(data: bytes) -> np.ndarray:
    """Read 16 or 24 bit PCM at 44100 Hz."""
    try:
        with wave.open(BytesIO(data), "rb") as file:
            channels, width, rate = file.getnchannels(), file.getsampwidth(), file.getframerate()
            raw = file.readframes(file.getnframes())
    except (wave.Error, EOFError) as error:
        raise WavError(f"not a PCM WAV file: {error}") from error

    if rate != SAMPLE_RATE:
        raise WavError(f"sample rate is {rate}, expected {SAMPLE_RATE}")
    if width not in (2, 3):
        raise WavError(f"{width * 8} bit is not supported, use 16 or 24 bit")

    # Put the bytes in the upper part of a 32 bit integer, so the sign is correct.
    padded = np.zeros((len(raw) // width, 4), dtype=np.uint8)
    padded[:, 4 - width :] = np.frombuffer(raw, dtype=np.uint8).reshape(-1, width)
    numbers = padded.reshape(-1).view("<i4") >> (8 * (4 - width))
    return numbers.reshape(-1, channels) / float(2 ** (8 * width - 1) - 1)
