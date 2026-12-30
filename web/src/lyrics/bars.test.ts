import { expect, test } from 'vitest'
import { measure, rangeOf } from './bars.ts'

test('the range follows the tempo, and a hook takes the lower half', () => {
  expect(rangeOf('normal', 90, false)).toEqual([10, 12])
  expect(rangeOf('normal', 110, false)).toEqual([7, 10])
  expect(rangeOf('normal', 150, false)).toEqual([7, 10])
  expect(rangeOf('dense', 151, false)).toEqual([8, 10])
  expect(rangeOf('normal', 142, true)).toEqual([7, 8])
})

test('every bar has a place, also without words', () => {
  const bars = measure('', 8, 'AABB', [7, 10])
  expect(bars.map((bar) => bar.letter).join('')).toBe('AABBAABB')
  expect(bars.every((bar) => bar.syllables === null && bar.rhyme === null && bar.off === 0)).toBe(true)
})

test.each([
  ['AABB', [null, 0, null, 2, null, 4]],
  ['ABAB', [null, null, 0, 1, null, null]],
  ['AAAA', [null, 0, 1, 2, null, 4]],
] as const)('%s compares the right bars', (scheme, partners) => {
  expect(measure('', 6, scheme, [7, 10]).map((bar) => bar.partner)).toEqual(partners)
})

test('says how far a line is from the range, and from its partner', () => {
  const [first, second, third] = measure('zaman\nkaranlık sokakta duman\nsaat 3', 3, 'AABB', [3, 5])
  expect(first).toMatchObject({ syllables: 2, off: -1, uneven: false })
  expect(second).toMatchObject({ syllables: 8, off: 3, uneven: true, rhyme: { level: 2 } })
  expect(third).toMatchObject({ off: 0, unclear: ['3'], uneven: false })
})

test('measures lines that have no bar, but no empty ones', () => {
  expect(measure('bir\niki\nüç\n\n', 2, 'AABB', [1, 2])).toHaveLength(3)
  expect(measure('\n\n\n\n', 2, 'AABB', [1, 2])).toHaveLength(2)
})
