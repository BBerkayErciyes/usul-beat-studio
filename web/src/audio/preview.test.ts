import { describe, expect, test } from 'vitest'
import { NEUTRAL_MIX, newEvent, withControl, type Edit } from '../beat/edit.ts'
import { KITS } from '../test/fixtures.ts'
import { cutKit, type Kit } from './kit.ts'
import { tuned } from './pitch.ts'
import { highShelf, shorterTail } from './filters.ts'
import { frameOf, planHits, voiceOf } from './preview.ts'
import { withoutRepeats } from './takes.ts'

/** Two sounds: a tek with a soft layer of two takes and a loud one, and a dum. */
const audio = {
  length: 40,
  numberOfChannels: 1,
  getChannelData: () => Float32Array.from({ length: 40 }, (_, i) => i / 40),
}
const kit: Kit = cutKit(
  {
    format_version: 1,
    sha256: 'ab',
    sample_rate: 44_100,
    frames: 40,
    sounds: {
      tek: {
        gain_db: -6,
        pan: 0.2,
        layers: [
          { max_velocity: 60, takes: [{ start: 0, frames: 10 }, { start: 10, frames: 10 }] },
          { max_velocity: 127, takes: [{ start: 20, frames: 10 }] },
        ],
      },
      dum: { gain_db: 0, pan: 0, layers: [{ max_velocity: 127, takes: [{ start: 30, frames: 10 }] }] },
    },
  },
  audio as unknown as AudioBuffer,
)
const timing = { ticks: 17_280, frames: 865_964, microsecondsPerQuarter: 545_455 }
const edit = (events: Edit['events'], mix = NEUTRAL_MIX): Edit => ({ events, mix, kit: 'any' })

// Values of the worker's sample_position.
test.each([
  [0, 545_455, 0],
  [1, 545_455, 50],
  [479, 545_455, 24_004],
  [8_640, 631_579, 501_347],
  [17_279, 542_986, 861_995],
  // Exactly between two frames, 220.5 and 1543.5.
  [8, 300_000, 220],
  [56, 300_000, 1_544],
])('tick %i at %i microseconds is frame %i', (tick, tempo, frame) => {
  expect(frameOf(tick, tempo)).toBe(frame)
})

describe('planHits', () => {
  test('uses takes in turn, separately for each layer', () => {
    const events = [0, 120, 240, 360].map((tick, i) => newEvent('tek', tick, i === 1 ? 100 : 40))
    const hits = planHits(edit(events), kit, timing)
    expect(hits.map(({ layer, take }) => [layer, take])).toEqual([[0, 0], [1, 0], [0, 1], [0, 0]])
    expect(hits[1].gain).toBeCloseTo((100 / 127) ** 2 * 10 ** (-6 / 20), 12)
  })

  test('orders by the sounding tick, so an early hit of the first step is the last one', () => {
    const hits = planHits(edit([newEvent('tek', 0, 40, -30), newEvent('tek', 240, 40)]), kit, timing)
    expect(hits.map(({ frame, take }) => [frame, take])).toEqual([
      [frameOf(240, 545_455), 0],
      [frameOf(17_250, 545_455), 1],
    ])
  })

  test('leaves muted strokes out and adds the volume', () => {
    const events = [newEvent('tek', 0, 127), newEvent('dum', 0, 127)]
    const mix = withControl(withControl(NEUTRAL_MIX, 'tek', { muted: true }), 'dum', { gainDb: -12 })
    const hits = planHits(edit(events, mix), kit, timing)
    expect(hits.map(({ stroke }) => stroke)).toEqual(['dum'])
    expect(hits[0].gain).toBeCloseTo(10 ** (-12 / 20), 12)
  })
})

// Values of the worker's tuned().
test.each([
  [-6, [0, 0.338388348, 0.769922446, 0.967552718, 0.393921292, -0.184952249, -0.619978464, -0.762967311, -0.163887968, 0.129329609]],
  [2, [0, 0.569456271, 0.90358251, -0.04688599, -0.721659753, -0.211110837, 0.043914924]],
  [6, [0, 0.769922446, 0.393921292, -0.619978464, -0.163887968]],
])('tuning by %i semitones gives the samples of the worker', (semitones, expected) => {
  const result = tuned(Float32Array.of(0, 0.5, 1, 0.25, -0.5, -0.75, 0.1, 0), semitones)
  expect(result).toHaveLength(expected.length)
  expected.forEach((sample, i) => expect(result[i]).toBeCloseTo(sample, 6))
})

test('neutral tuning returns the sound itself', () => {
  const sound = new Float32Array(4)
  expect(tuned(sound, 0)).toBe(sound)
})

// Values of the worker's without_repeats().
test.each([
  [
    [0, 1, 1, 0, 0, 1, 0],
    [[0, 1], [2, 3]],
    [[0, 1], [1, 0], [1, 1], [0, 0], [0, 1], [1, 0], [0, 0]],
  ],
  // An odd number of hits of one layer: the last one borrows from the other.
  [[0, 0, 0], [[0, 1], [2, 3]], [[0, 0], [0, 1], [1, 0]]],
  // Two layers with the same recordings.
  [[1, 1, 1, 0, 1], [[0, 1, 2], [0, 1, 2]], [[1, 2], [1, 0], [1, 1], [0, 0], [1, 1]]],
  [[0, 0], [[0]], [[0, 0], [0, 0]]],
  [[], [[0]], []],
])('takes for the layers %j of %j', (layers, recordings, expected) => {
  expect(withoutRepeats(layers, recordings)).toEqual(expected)
})

// Values of the worker's high_shelf() and shorter_tail().
test('the filters of a preset give the samples of the worker', () => {
  const sound = Float32Array.of(0, 0.5, 1, 0.25, -0.5, -0.75, 0.1, 0)
  const near = (result: Float32Array, expected: number[]) => {
    expect(result).toHaveLength(expected.length)
    expected.forEach((sample, i) => expect(result[i]).toBeCloseTo(sample, 6))
  }
  near(
    highShelf(sound, { hz: 1100, gainDb: -8 }),
    [0, 0.213259937, 0.453591339, 0.185288514, -0.128491904, -0.270196386, 0.047046686, 0.009394083],
  )
  near(
    shorterTail(sound, { holdMs: 0.05, decayMs: 0.1 }),
    [0, 0.5, 1, 0.208760739, -0.332812284, -0.397934078, 0.042293185, 0],
  )
  expect(highShelf(sound, { hz: 1100, gainDb: 0 })).toBe(sound)
})

describe('a mix preset', () => {
  const preset = KITS.defaultPreset
  const events = [newEvent('tek', 0, 127), newEvent('kick', 480, 127)]
  const tekOf = (each: Edit) => planHits(each, kit, timing, preset).find(({ stroke }) => stroke === 'tek')!

  test('is added to the controls', () => {
    const mix = withControl(NEUTRAL_MIX, 'tek', { gainDb: 3, semitones: 1 })
    expect(tekOf(edit(events, mix)).voice).toMatchObject({ gainDb: -5, semitones: -1, shelf: { gainDb: -6 } })
    expect(voiceOf(kit, mix, preset, 'kick').semitones).toBe(0)
  })

  test('does nothing without a trap stroke that is heard', () => {
    const neutral = { gainDb: -6, semitones: 0, shelf: undefined }
    expect(tekOf(edit(events.slice(0, 1))).voice).toMatchObject(neutral)
    expect(tekOf(edit(events, withControl(NEUTRAL_MIX, 'kick', { muted: true }))).voice).toMatchObject(neutral)
  })
})

test('a take starts before its hit by the length of its lead-in, also around the end of the loop', () => {
  const tek = kit.sounds.get('tek')!
  const recorded: Kit = { ...kit, format: 2, sounds: new Map([['tek', { ...tek, onsetFrames: 5 }]]) }
  const mix = withControl(NEUTRAL_MIX, 'tek', { semitones: 12 })
  const hits = planHits(edit([newEvent('tek', 0, 40), newEvent('tek', 240, 40)], mix), recorded, timing)
  expect(hits.map(({ frame }) => frame)).toEqual([timing.frames - 3, frameOf(240, 545_455) - 3])
})
