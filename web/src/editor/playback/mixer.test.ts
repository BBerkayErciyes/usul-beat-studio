import { beforeEach, expect, test } from 'vitest'
import { Mixer } from './mixer.worklet.js'
import type { Samples, ToMixer } from './protocol.ts'

const FRAMES = 5000
const LONG = 6000
/** A master that changes nothing below its ceiling. */
const plain = [[1, 0, 0], [1, 0, 0]]
const still = Array.from({ length: 65 }, (_, tap) => (tap === 32 ? 1 : 0))
const NUMBERS = {
  low: [plain],
  side: [plain],
  knee: 0.7,
  later: [still, still, still],
  earlier: [still, still, still],
  ceiling: 0.86,
  look: 176,
  release: 50 / 44100,
}
let mixer: Mixer
const filled = (frames: number, value: number): Samples => new Float32Array(2 * frames).fill(value)
const send = (...changes: ToMixer[]) => {
  mixer.queue.push(...changes)
  return mixer.apply(Infinity)
}
const start = (sweep: { low: number; high: number; turns: number } | null = null, swept = false) =>
  send(
    { type: 'start', frames: FRAMES, long: LONG, sweep },
    { type: 'curve', number: 0, at: 0, values: new Float32Array(LONG).fill(1) },
    { type: 'set', track: 'a', samples: filled(LONG, 0.1), gain: 1, filters: [], swept, curves: [0] },
  )
/** The left side of some frames before the master, or after it. */
function premix(frames: number): number[] {
  const result: number[] = []
  while (result.length < frames) {
    const count = mixer.premix(frames - result.length)
    for (let k = 0; k < count; k++) result.push(mixer.mix[2 * k])
  }
  return result
}
function played(frames: number): number[] {
  const out = new Float32Array(2 * frames)
  mixer.render(out, frames)
  return [...out].filter((_, at) => at % 2 === 0)
}
beforeEach(() => {
  mixer = new Mixer(NUMBERS)
  start()
})

test('what rings after the end comes back at the start', () => {
  const round = premix(FRAMES)
  expect(round[0]).toBeCloseTo(0.2)
  expect(round[LONG - FRAMES]).toBeCloseTo(0.1)
  expect(premix(1)[0]).toBeCloseTo(0.2)
})

test('a change comes in without a click, and in the next round it is there from the start', () => {
  premix(2000)
  expect(send({ type: 'add', track: 'a', at: 1500, samples: filled(1000, 0.4), factor: 1 }, { type: 'done', edit: 7, track: 'a' })).toMatchObject([
    { edit: 7, track: 'a' },
  ])
  const now = premix(300)
  expect(now[0]).toBeCloseTo(0.1)
  expect(now[110]).toBeCloseTo(0.3)
  expect(now[299]).toBeCloseTo(0.5)
  premix(FRAMES - 300)
  expect(premix(1)[0]).toBeCloseTo(0.5)
  send({ type: 'add', track: 'a', at: 1500, samples: filled(1000, 0.4), factor: -1 })
  premix(FRAMES)
  expect(premix(1)[0]).toBeCloseTo(0.1)
})

test('a new buffer and a new ducking come in the same way', () => {
  send({ type: 'set', track: 'a', samples: filled(LONG, 0.3), gain: 1, filters: [], swept: false, curves: [0] })
  expect(premix(300).map((value) => value / 2)[110]).toBeCloseTo(0.2)
  send({ type: 'curve', number: 0, at: 300, values: new Float32Array(500).fill(0.5) })
  const now = premix(300)
  // The end of the loop, which rings here too, is not turned down.
  expect([now[0], now[110], now[299]].map((value) => value / 2)).toEqual([0.3, 0.2625, 0.225].map((value) => expect.closeTo(value, 5)))
  premix(FRAMES - 300)
  expect(premix(1)[0] / 2).toBeCloseTo(0.225)
})

test('the size of a block does not matter, also where the loop starts again', () => {
  const rng = (k: number) => Math.sin(k * 12.9898) * 0.9
  const samples = new Float32Array(2 * LONG).map((_, k) => rng(k))
  const set: ToMixer = { type: 'set', track: 'a', samples, gain: 1, filters: [], swept: false, curves: [0] }
  send(set)
  const whole = played(2 * FRAMES)
  mixer = new Mixer(NUMBERS)
  start()
  send(set)
  const pieces: number[] = []
  while (pieces.length < 2 * FRAMES) pieces.push(...played(Math.min(97, 2 * FRAMES - pieces.length)))
  expect(Math.max(...pieces.map((value, k) => Math.abs(value - whole[k])))).toBeLessThan(1e-6)
})

test('nothing gets louder than the ceiling', () => {
  send({ type: 'add', track: 'a', at: 3000, samples: filled(100, 3), factor: 1 })
  const loudest = Math.max(...played(2 * FRAMES).map(Math.abs))
  expect(loudest).toBeLessThanOrEqual(NUMBERS.ceiling + 1e-6)
  expect(loudest).toBeGreaterThan(0.8)
})

test('a moving filter leaves deep tones and takes high ones, depending on the place', () => {
  const tone = (hz: number) => new Float32Array(2 * LONG).map((_, k) => 0.5 * Math.sin((2 * Math.PI * hz * (k >> 1)) / 44100))
  const loudest = (hz: number, from: number) => {
    mixer = new Mixer(NUMBERS)
    start({ low: 300, high: 15_000, turns: 0 }, true)
    send({ type: 'set', track: 'a', samples: tone(hz), gain: 1, filters: [], swept: true, curves: [0] })
    return Math.max(...premix(FRAMES).slice(from, from + 500).map(Math.abs))
  }
  expect(loudest(5000, 1200)).toBeLessThan(0.1)
  expect(loudest(5000, 4400)).toBeGreaterThan(0.4)
  expect(loudest(100, 1200)).toBeGreaterThan(0.4)
})
