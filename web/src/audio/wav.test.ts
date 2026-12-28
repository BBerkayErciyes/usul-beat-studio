import { expect, test } from 'vitest'
import { encodeWav } from './wav.ts'

test('writes 24 bit stereo, little endian, left before right', () => {
  const file = encodeWav([Float32Array.of(0, 1, -1), Float32Array.of(0.5, -0.5, 2)])
  const bytes = new Uint8Array(file)
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
  const view = new DataView(file)
  expect(view.getUint32(4, true)).toBe(file.byteLength - 8)
  expect([20, 22, 32, 34].map((at) => view.getUint16(at, true))).toEqual([1, 2, 6, 24])
  expect([24, 28, 40].map((at) => view.getUint32(at, true))).toEqual([44_100, 264_600, 18])

  const samples = Array.from({ length: 6 }, (_, i) => view.getInt16(45 + i * 3, true) * 256 + bytes[44 + i * 3])
  // Too loud samples are held at the limit.
  expect(samples).toEqual([0, 4_194_304, 8_388_607, -4_194_303, -8_388_607, 8_388_607])
})
