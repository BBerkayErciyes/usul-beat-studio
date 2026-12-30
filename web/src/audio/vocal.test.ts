import { describe, expect, test } from 'vitest'
import { SAMPLE_RATE } from './rate.ts'
import { cutSeconds, encodeWav, levelled, mixDown, type Vocal } from './vocal.ts'

const flat = (frames: number, value: number) => new Float32Array(frames).fill(value)
const vocal = (samples: Float32Array<ArrayBuffer>, more: Partial<Vocal> = {}): Vocal => ({
  name: 'a',
  channels: [samples],
  gainDb: 0,
  offset: 0,
  ...more,
})
const frames = (seconds: number) => seconds * SAMPLE_RATE

describe('voice and beat', () => {
  const beat = [flat(frames(2), 0.25), flat(frames(2), -0.25)]

  test('the voice starts at its place, with its volume, on both sides', () => {
    const [left, right] = mixDown(beat, vocal(flat(100, 0.5), { offset: 1, gainDb: -20 }), false)
    expect(left).toHaveLength(frames(2))
    expect(left[frames(1) - 1]).toBeCloseTo(0.25)
    expect(left[frames(1)]).toBeCloseTo(0.3)
    expect(right[frames(1) + 99]).toBeCloseTo(-0.2)
    expect(left[frames(1) + 100]).toBeCloseTo(0.25)
  })

  test('a negative start leaves out the beginning of the voice, without a click', () => {
    const rising = Float32Array.from({ length: frames(1) }, (_, i) => i / frames(1) / 4)
    const [left] = mixDown(beat, vocal(rising, { offset: -0.5 }), false)
    expect(left[0]).toBeCloseTo(0.25)
    expect(left[500]).toBeCloseTo(0.25 + 0.125 + 500 / frames(1) / 4)
  })

  test('a song keeps its length and the voice fades at its end', () => {
    const long = vocal(flat(frames(3), 0.5))
    const [left] = mixDown(beat, long, false)
    expect(left).toHaveLength(frames(2))
    expect(left.at(-1)).toBeCloseTo(0.25, 2)
    expect(cutSeconds(long, 2)).toBeCloseTo(1)
  })

  test('a loop goes on until the voice has ended', () => {
    const [left] = mixDown(beat, vocal(flat(frames(3), 0.5)), true)
    expect(left).toHaveLength(frames(4))
    expect(left.at(-1)).toBeCloseTo(0.25)
  })

  test('is turned down only when it would be too loud, and then both together', () => {
    const [left, right] = mixDown(beat, vocal(flat(frames(1), 1)), false)
    expect(left[0]).toBeCloseTo(10 ** (-1 / 20))
    expect(right[0] / left[0]).toBeCloseTo(0.75 / 1.25)
    expect(mixDown(beat, vocal(flat(10, 0.1)), false)[0].at(-1)).toBe(0.25)
  })
})

test('quiet and loud voices come to the same level, and pauses do not count', () => {
  const tone = (level: number) =>
    Float32Array.from({ length: frames(2) }, (_, i) => (i < frames(1) ? level * Math.sin(i / 10) : 0))
  const [quiet] = levelled([tone(0.01)])!
  const [loud] = levelled([tone(0.9)])!
  expect(Math.max(...quiet.slice(0, 1000))).toBeCloseTo(Math.max(...loud.slice(0, 1000)), 3)
  expect(Math.max(...loud.slice(0, 1000))).toBeCloseTo(10 ** (-14 / 20) * Math.SQRT2, 1)
  expect(levelled([flat(5000, 0)])).toBeNull()
})

test('writes 24 bit WAV', async () => {
  const reader = new FileReader()
  reader.readAsArrayBuffer(encodeWav([flat(2, 1), flat(2, -0.5)]))
  await new Promise((resolve) => reader.addEventListener('load', resolve))
  const data = new DataView(reader.result as ArrayBuffer)
  expect(data.byteLength).toBe(44 + 12)
  expect(data.getUint32(24, true)).toBe(SAMPLE_RATE)
  expect(data.getUint16(34, true)).toBe(24)
  expect([data.getUint8(44), data.getUint8(45), data.getUint8(46)]).toEqual([0xff, 0xff, 0x7f])
  expect(data.getInt8(49)).toBe(-64)
})
