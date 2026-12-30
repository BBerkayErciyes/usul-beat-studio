import { expect, test } from 'vitest'
import type { Note } from '../song.ts'
import { difference, ducked, duckedSpan, soundsOf } from './notes.ts'

const timing = { perTick: 60 / 140 / 480, hits: { closed_hat: 4000, open_hat: 20_000 } }
const hit = (tick: number, velocity = 100, lane = 'kick'): Note => [tick, 60, 0, velocity, lane, false, 0]
const bass = (tick: number, length: number, slides = false, velocity = 100): Note => [tick, length, 30, velocity, '', slides, 0]
const sounds = (track: string, notes: Note[], snares: Note[] = []) => soundsOf(track, notes, snares, timing)

test('a drum sounds the same everywhere, only its level follows the velocity', () => {
  const [first, second] = sounds('kick', [hit(0), hit(490, 50)])
  expect(second.key).toBe(first.key)
  expect(second.level / first.level).toBeCloseTo(0.25)
})

test('a hat knows the snares around it, because they turn it down', () => {
  const near = (snare: number, lane = 'closed_hat') => sounds('hats', [hit(1920, 100, lane)], [hit(snare, 100, 'snare')])[0].near
  expect(near(1920)).toEqual([1920])
  expect(near(1920 - 120)).toEqual([1920 - 120])
  expect(near(1920 - 480)).toEqual([])
  expect(near(1920 + 480)).toEqual([])
  expect(near(1920 + 480, 'open_hat')).toEqual([1920 + 480])
})

test('notes of the 808 that slide are one sound, and the next note can cut it off', () => {
  const [slid, last] = sounds('808', [bass(0, 480), bass(480, 480, true), bass(960, 480)])
  expect(slid.notes.map(([tick, , , velocity]) => [tick, velocity])).toEqual([[0, 100], [480, 100], [960, 0]])
  expect(last.notes).toHaveLength(1)
  const [free] = sounds('808', [bass(0, 480), bass(960, 480)])
  expect(free.notes).toHaveLength(1)
  // Its distortion follows its level, so this is another sound.
  expect(sounds('808', [bass(0, 480, false, 90)])[0].key).not.toBe(free.key)
})

test('only what has changed is added and taken out', () => {
  const before = sounds('kick', [hit(0), hit(480), hit(960)])
  const after = sounds('kick', [hit(0), hit(600), hit(960, 50)])
  const changes = difference(before, after).map(({ sound, factor }) => [sound.start, Math.sign(factor)])
  expect(changes.sort()).toEqual([[before[1].start, -1], [before[2].start, -1], [after[1].start, 1]].sort())
  expect(difference(before, before)).toEqual([])
})

test('a kick turns the others down before it starts, for its time only, also around the end', () => {
  const shape = { depth_db: 9, hold: 0.035, release: 0.13 }
  const long = 40_000
  const gains = ducked([20, 20_000], shape, 0, long, long)
  expect(gains[20_000]).toBeCloseTo(10 ** (-9 / 20))
  expect(gains[19_000]).toBe(1)
  expect(gains[29_000]).toBe(1)
  expect(gains[long - 60]).toBeLessThan(1)
  // A piece of the curve is the same as in the whole.
  const { from, count } = duckedSpan(20_000, shape)
  expect(ducked([20, 20_000], shape, from, count, long)).toEqual(gains.slice(from, from + count))
  expect([gains[from], gains[from + count - 1]]).toEqual([1, 1])
})
