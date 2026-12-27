import { describe, expect, test } from 'vitest'
import { barSeconds, createTimeline, parseMeter, positionAt } from './timeline.ts'

const nineEight = createTimeline([9, 8], [2, 2, 2, 3], 8)
const fourFour = createTimeline([4, 4], [2, 2], 8)

describe('9/8, grouped 2+2+2+3', () => {
  test('has bars of nine eighth notes and a longer last group', () => {
    expect(nineEight.ticksPerBeat).toBe(240)
    expect(nineEight.ticksPerBar).toBe(2160)
    expect(nineEight.groups).toEqual([
      { size: 2, start: 0, end: 480 },
      { size: 2, start: 480, end: 960 },
      { size: 2, start: 960, end: 1440 },
      { size: 3, start: 1440, end: 2160 },
    ])
  })

  test.each([
    [0, { bar: 0, tick: 0, group: 0 }],
    [479, { bar: 0, tick: 479, group: 0 }],
    [480, { bar: 0, tick: 480, group: 1 }],
    [1440, { bar: 0, tick: 1440, group: 3 }],
    [2159, { bar: 0, tick: 2159, group: 3 }],
    [2160, { bar: 1, tick: 0, group: 0 }],
    [7 * 2160 + 1500, { bar: 7, tick: 1500, group: 3 }],
  ])('finds tick %i', (tick, position) => {
    expect(positionAt(nineEight, tick)).toEqual(position)
  })
})

describe('4/4, grouped 2+2', () => {
  test.each([
    [0, { bar: 0, tick: 0, group: 0 }],
    [959, { bar: 0, tick: 959, group: 0 }],
    [960, { bar: 0, tick: 960, group: 1 }],
    [3 * 1920 + 960, { bar: 3, tick: 960, group: 1 }],
  ])('finds tick %i', (tick, position) => {
    expect(fourFour.ticksPerBar).toBe(1920)
    expect(positionAt(fourFour, tick)).toEqual(position)
  })
})

test('positions outside the loop wrap around', () => {
  expect(positionAt(nineEight, 8 * 2160 + 480)).toEqual({ bar: 0, tick: 480, group: 1 })
  expect(positionAt(nineEight, -60)).toEqual({ bar: 7, tick: 2100, group: 3 })
})

test('a grouping that does not fill the meter is not used', () => {
  expect(createTimeline([9, 8], [2, 2], 8).groups).toEqual([{ size: 9, start: 0, end: 2160 }])
})

test('bar length follows from quarter notes per minute', () => {
  expect(barSeconds(nineEight, 120)).toBe(2.25)
  expect(barSeconds(fourFour, 120)).toBe(2)
})

test('reads a meter', () => {
  expect(parseMeter('9/8')).toEqual([9, 8])
  expect(() => parseMeter('nine')).toThrow('nine')
})
