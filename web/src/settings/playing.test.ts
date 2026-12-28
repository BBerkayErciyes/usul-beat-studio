import { beforeEach, expect, test, vi } from 'vitest'
import { assignKey, DEFAULT_PLAYING, keyLabel, loadPlaying, storePlaying, strokeOf } from './playing.ts'

const { keys } = DEFAULT_PLAYING

beforeEach(() => localStorage.clear())

test('every stroke has its own key', () => {
  expect(new Set(Object.values(keys)).size).toBe(8)
  expect(strokeOf(keys, 'KeyJ')).toBe('tek')
  expect(strokeOf(keys, 'KeyZ')).toBeUndefined()
})

test('a key is changed unless it has another meaning', () => {
  expect(assignKey(keys, 'dum', 'Comma')).toEqual({ ...keys, dum: 'Comma' })
  expect(assignKey(keys, 'dum', 'KeyF')).toEqual(keys)
  expect(assignKey(keys, 'dum', 'KeyJ')).toEqual({ reason: 'taken', by: 'tek' })
  for (const code of ['KeyR', 'KeyT', 'Digit1', 'Space', 'Enter', 'ArrowLeft', 'Escape', 'ShiftLeft', 'F5']) {
    expect(assignKey(keys, 'dum', code), code).toEqual({ reason: 'command' })
  }
})

test('the choice is remembered', () => {
  const changed = { ...DEFAULT_PLAYING, keys: { ...keys, dum: 'KeyB' }, delay: 42, click: false }
  storePlaying(changed)
  expect(loadPlaying()).toEqual(changed)
})

test.each([
  'no json',
  '{"keys": {"dum": "KeyF"}}',
  JSON.stringify({ keys: { ...keys, dum: 'KeyJ' } }),
  JSON.stringify({ keys: { ...keys, dum: 'Space' }, delay: 'late' }),
  'null',
])('damaged data gives the defaults: %s', (stored) => {
  localStorage.setItem('usul-beat-playing', stored)
  expect(loadPlaying()).toEqual(DEFAULT_PLAYING)
})

test('a browser that stores nothing is no problem', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('denied')
  })
  expect(() => storePlaying(DEFAULT_PLAYING)).not.toThrow()
})

test('shows the letter of the real keyboard', () => {
  expect(keyLabel('KeyF')).toBe('F')
  expect(keyLabel('Numpad4')).toBe('Num 4')
  expect(keyLabel('KeyI', new Map([['KeyI', 'i']]))).toBe('I')
  const turkish = new Map([
    ['KeyI', 'ı'],
    ['Quote', 'i'],
  ])
  expect(keyLabel('KeyI', turkish)).toBe('I')
  expect(keyLabel('Quote', turkish)).toBe('İ')
})
