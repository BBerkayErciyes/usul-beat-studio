import { fireEvent, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { needsSpace, useSpaceKey } from './useSpaceKey.ts'

afterEach(() => document.body.replaceChildren())

function add(html: string): HTMLElement {
  document.body.innerHTML = html
  return document.body.firstElementChild as HTMLElement
}

test('space acts once for each press', () => {
  const act = vi.fn()
  const { unmount } = renderHook(() => useSpaceKey(act))
  expect(fireEvent.keyDown(document.body, { code: 'Space' })).toBe(false)
  fireEvent.keyDown(document.body, { code: 'Space', repeat: true })
  fireEvent.keyUp(document.body, { code: 'Space' })
  fireEvent.keyDown(document.body, { code: 'KeyA' })
  expect(act).toHaveBeenCalledTimes(1)
  unmount()
  fireEvent.keyDown(document.body, { code: 'Space' })
  expect(act).toHaveBeenCalledTimes(1)
})

test.each(['<input type="text">', '<textarea></textarea>', '<select></select>'])('space stays in %s', (html) => {
  const act = vi.fn()
  renderHook(() => useSpaceKey(act))
  fireEvent.keyDown(add(html), { code: 'Space' })
  expect(act).not.toHaveBeenCalled()
})

test('space plays while a slider is focused', () => {
  const act = vi.fn()
  renderHook(() => useSpaceKey(act))
  fireEvent.keyDown(add('<input type="range">'), { code: 'Space' })
  expect(act).toHaveBeenCalledTimes(1)
})

// After a file was chosen with the mouse, its field is focused, and space must not ask for a file again.
test.each(['<button></button>', '<input type="file">'])('%s keeps the key only when it was reached with the keyboard', (html) => {
  const control = add(html)
  expect(needsSpace(control, true)).toBe(true)
  expect(needsSpace(control, false)).toBe(false)
})
