import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Player } from '../audio/player.ts'
import { record } from '../audio/recorder.ts'
import type { Vocal } from '../audio/vocal.ts'
import { vocalStore } from '../audio/vocalStore.ts'
import { job } from '../test/fixtures.ts'
import { Vocals } from './Vocals.tsx'

vi.mock('../audio/recorder.ts', async (original) => ({ ...(await original<object>()), record: vi.fn() }))
vi.mock('../audio/vocalStore.ts', () => ({ vocalStore: { load: vi.fn(), save: vi.fn(), remove: vi.fn() } }))

const LOUD = new Float32Array(44_100).fill(0.5)
const kept = new Map<string, Vocal>()

beforeEach(() => {
  kept.clear()
  vi.mocked(vocalStore.load).mockImplementation(async (place) => kept.get(place))
  vi.mocked(vocalStore.save).mockImplementation(async (place, vocal) => void kept.set(place, vocal) as never)
  vi.mocked(vocalStore.remove).mockImplementation(async (place) => void kept.delete(place) as never)
})

/** A player that only knows whether it plays. */
function fakePlayer() {
  const listeners = new Set<() => void>()
  const player = {
    key: null as string | null,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(key: string | null) {
      player.key = key
      listeners.forEach((listener) => listener())
    },
    context: async () => ({}),
    play: vi.fn(async (key: string) => player.set(key)),
    stop: vi.fn(() => player.set(null)),
    heard: () => (player.key ? (time: number) => time : null),
    setVocal: vi.fn(),
  }
  return player
}

/** A microphone that is allowed when the test says so. */
function microphone() {
  let allow = () => {}
  const cancel = vi.fn()
  const stop = vi.fn(async () => ({ samples: LOUD, startedAt: 1, delay: 0 }))
  vi.mocked(record).mockImplementation(
    () => new Promise((resolve) => (allow = () => resolve({ cancel, stop }))),
  )
  return { cancel, stop, allow: () => act(async () => allow()) }
}

function setUp(from: { name: string; seconds: number } | null = null) {
  const player = fakePlayer()
  const onRecording = vi.fn()
  const sound = { key: 'song', data: new ArrayBuffer(44 + 6 * 44_100), loop: false }
  const vocals = (isSeen: boolean) => (
    <Vocals
      job={job({ state: 'COMPLETED' })}
      sound={sound}
      from={from}
      player={player as unknown as Player}
      isSeen={isSeen}
      onRecording={onRecording}
    />
  )
  const view = render(vocals(true))
  return { player, onRecording, ...view, hide: () => view.rerender(vocals(false)) }
}

const pressRecord = async (name = 'Record') => {
  const button = screen.getByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled())
  await userEvent.click(button)
}

test('a recording is on the disk as soon as it has ended', async () => {
  const mic = microphone()
  const { player, onRecording } = setUp()
  await pressRecord()
  await mic.allow()
  expect(player.play).toHaveBeenCalledOnce()
  await act(async () => player.stop())
  expect(await screen.findByText('Recording')).toBeVisible()
  expect(kept.size).toBe(1)
  expect(onRecording.mock.calls).toEqual([[true], [false]])
})

test('leaving while the browser asks for the microphone turns it off, and nothing plays', async () => {
  const mic = microphone()
  const { player, onRecording, unmount } = setUp()
  await pressRecord()
  unmount()
  await mic.allow()
  expect(mic.cancel).toHaveBeenCalledOnce()
  expect(player.play).not.toHaveBeenCalled()
  expect(onRecording).toHaveBeenLastCalledWith(false)
})

test('the song keeps its place from the moment of the click', async () => {
  const mic = microphone()
  const { onRecording } = setUp()
  await pressRecord()
  // The song can be ready while the browser asks, and must not take the place of the loop.
  expect(onRecording).toHaveBeenLastCalledWith(true)
  await mic.allow()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Stop recording' })).toBeVisible())
})

test('a recording starts at the part that is chosen', async () => {
  const mic = microphone()
  const { player } = setUp({ name: 'Verse', seconds: 0.5 })
  await pressRecord('Record from Verse')
  await mic.allow()
  expect(player.play).toHaveBeenCalledWith('song', expect.anything(), 0.5, false)
})

test('another page turns the microphone off, keeps the take, and lets the song play', async () => {
  const mic = microphone()
  const { player, hide } = setUp()
  await pressRecord()
  await mic.allow()
  await act(async () => hide())
  expect(mic.stop).toHaveBeenCalledOnce()
  expect(kept.size).toBe(1)
  expect(player.key).toBe('song')
})

test('another page while the browser asks for the microphone: nothing is recorded', async () => {
  const mic = microphone()
  const { player, hide } = setUp()
  await pressRecord()
  await act(async () => hide())
  await mic.allow()
  expect(mic.cancel).toHaveBeenCalledOnce()
  expect(player.play).not.toHaveBeenCalled()
})
