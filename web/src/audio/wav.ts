import { SAMPLE_RATE } from './loopPlayer.ts'

const FULL_SCALE = 2 ** 23 - 1
const HEADER = 44
const BYTES = 3

/** 24 bit PCM, like the files of worker/src/usul_worker/wav.py. */
export function encodeWav(channels: readonly Float32Array[]): ArrayBuffer {
  const frames = channels[0].length
  const size = frames * channels.length * BYTES
  const file = new ArrayBuffer(HEADER + size + (size % 2))
  const view = new DataView(file)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, file.byteLength - 8, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels.length, true)
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE * channels.length * BYTES, true)
  view.setUint16(32, channels.length * BYTES, true)
  view.setUint16(34, BYTES * 8, true)
  text(36, 'data')
  view.setUint32(40, size, true)
  let at = HEADER
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of channels) {
      const sample = Math.round(Math.max(-1, Math.min(1, channel[frame])) * FULL_SCALE)
      view.setInt16(at, sample, true)
      view.setInt8(at + 2, sample >> 16)
      at += BYTES
    }
  }
  return file
}
