import { expect, test } from 'vitest'
import { createTimeline } from '../beat/timeline.ts'
import { clicksOfBar } from './click.ts'
import { measureDelay } from './latency.ts'

const clicks = Array.from({ length: 12 }, (_, i) => 10 + i / 2)

test('the median ignores single bad taps and the first four clicks', () => {
  const delays = [0.2, 0.2, 0.2, 0.2, 0.04, 0.05, 0.04, 0.2, 0.04, -0.1, 0.05, 0.04]
  expect(measureDelay(clicks, clicks.map((click, i) => click + delays[i]))).toBe(40)
})

test('taps before the click give a negative delay', () => {
  expect(measureDelay(clicks, clicks.map((click) => click - 0.02))).toBe(-20)
})

test('too few taps give no result', () => {
  expect(measureDelay(clicks, [])).toBeNull()
  expect(measureDelay(clicks, clicks.slice(0, 8))).toBeNull()
})

test('9/8 has nine clicks, and the groups are louder', () => {
  const levels = clicksOfBar(createTimeline([9, 8], [2, 2, 2, 3], 8)).map(({ level }) => level)
  expect(levels).toEqual(['bar', 'beat', 'group', 'beat', 'group', 'beat', 'group', 'beat', 'beat'])
})
