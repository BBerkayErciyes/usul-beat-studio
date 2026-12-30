"""WAV files in a form that a zip file makes a third smaller, without a change of a single bit.

Neighbouring samples are close to each other, so their differences are small numbers. These are stored byte
by byte: first the lowest byte of all of them, then the next one.
"""

import struct

import numpy as np

_HEAD = struct.Struct("<IIIBBB")  # Bytes before the samples, of samples, after them; channels, width, order.


def packed(wav: bytes) -> bytes:
    start = wav.index(b"data") + 8
    size = struct.unpack_from("<I", wav, start - 4)[0]
    channels, bits = struct.unpack_from("<H", wav, wav.index(b"fmt ") + 10)[0], wav[wav.index(b"fmt ") + 22]
    width = bits // 8
    samples = wav[start : start + size]
    rows = np.zeros((size // width, 4), np.uint8)
    rows[:, 4 - width :] = np.frombuffer(samples, np.uint8).reshape(-1, width)
    values = (rows.reshape(-1).view("<i4") >> (8 * (4 - width))).reshape(-1, channels)
    # Smooth sounds become smaller with the difference of the differences.
    first = np.diff(values, axis=0, prepend=0)
    second = np.diff(first, axis=0, prepend=0)
    order, best = min(((1, first), (2, second)), key=lambda each: np.abs(each[1].astype(np.int64)).sum())
    folded = ((best << 1) ^ (best >> 31)).T.reshape(-1)  # Small negative numbers become small positive ones.
    planes = folded.astype("<u4").view(np.uint8).reshape(-1, 4)[:, : width + 1].T.tobytes()
    head = _HEAD.pack(start, size, len(wav) - start - size, channels, width, order)
    return head + wav[:start] + wav[start + size :] + planes


def unpacked(data: bytes) -> bytes:
    before, size, after, channels, width, order = _HEAD.unpack_from(data)
    at = _HEAD.size
    head, tail = data[at : at + before], data[at + before : at + before + after]
    planes = np.frombuffer(data, np.uint8, offset=at + before + after).reshape(width + 1, -1)
    rows = np.zeros((planes.shape[1], 4), np.uint8)
    rows[:, : width + 1] = planes.T
    folded = rows.reshape(-1).view("<u4")
    values = ((folded >> 1).astype("<i4") ^ -(folded & 1).astype("<i4")).reshape(channels, -1)
    for _ in range(order):
        values = np.cumsum(values, axis=1, dtype="<i4")
    samples = np.ascontiguousarray(values.T).reshape(-1).astype("<i4").view(np.uint8).reshape(-1, 4)
    result = head + samples[:, :width].tobytes() + tail
    assert len(result) == before + size + after
    return result
