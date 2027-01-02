import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { guardSong, openBeat, openTab, usePlace } from './place.ts'

const [A, B] = ['3f2b8c1a-9d4e-4f6a-8b2c-1e5d7a9c0b3f', '4f2b8c1a-9d4e-4f6a-8b2c-1e5d7a9c0b3f']
beforeEach(() => {
  vi.stubGlobal('scrollTo', () => {})
  history.replaceState(null, '', '/')
})

const back = () =>
  act(async () => {
    const isDone = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }))
    history.back()
    await isDone
  })

test('the open song is left only after an answer, also with the back button', async () => {
  const { result } = renderHook(() => usePlace())
  act(() => openBeat(A))
  act(() => openBeat(B))
  let go = () => {}
  const guard = vi.fn((next: () => void) => {
    go = next
    return true
  })
  const release = guardSong(guard)

  // Another page is not another song.
  act(() => openTab('edit'))
  await back()
  expect(guard).not.toHaveBeenCalled()

  await back()
  expect(guard).toHaveBeenCalledOnce()
  expect(result.current.beatId).toBe(B)
  expect(location.search).toContain(B)
  act(() => openBeat(A))
  expect(result.current.beatId).toBe(B)
  act(() => go())
  expect(result.current.beatId).toBe(A)
  release()
  act(() => openBeat(B))
  expect(result.current.beatId).toBe(B)
})
