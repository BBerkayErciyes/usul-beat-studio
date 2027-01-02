import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { BeatApi, Job } from '../api/beatApi.ts'
import { ApiContext } from '../api/context.ts'
import { createQueryClient } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { job } from '../test/fixtures.ts'
import type { Tab } from './place.ts'
import { SongPages } from './SongPages.tsx'

vi.mock('../audio/vocalStore.ts', () => ({ vocalStore: { load: async () => undefined } }))

const artifact = (type: 'loop' | 'wav' | 'midi' | 'metadata') => ({ type, url: `/${type}`, contentType: 'x' })
const PREVIEW = job({ state: 'RENDERING', artifacts: [artifact('loop')] })
const DONE = job({
  state: 'COMPLETED',
  version: 2,
  artifacts: [artifact('midi'), artifact('wav'), artifact('loop'), artifact('metadata')],
})
const SECTIONS: { name: string; start_seconds: number; bars: number }[] = [
  { name: 'intro', start_seconds: 0, bars: 4 },
  { name: 'hook', start_seconds: 10, bars: 8 },
  { name: 'verse', start_seconds: 30, bars: 16 },
  { name: 'hook_last', start_seconds: 70, bars: 8 },
  { name: 'break', start_seconds: 85, bars: 4 },
  { name: 'outro', start_seconds: 92, bars: 4 },
]
const FILE = { format_version: 9, bpm: 144, key: 'F', mode: 'phrygian', seconds: 100, sections: SECTIONS }

beforeEach(() => localStorage.clear())

/** A player that only knows what it was told. */
function fakePlayer() {
  const listeners = new Set<() => void>()
  const player = {
    key: null as string | null,
    state: 'stopped',
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(key: string | null) {
      Object.assign(player, { key, state: key ? 'playing' : 'stopped' })
      listeners.forEach((listener) => listener())
    },
    position: vi.fn((): number | null => null),
    stop: vi.fn(() => player.set(null)),
    play: vi.fn(async (key: string) => player.set(key)),
    seek: vi.fn(),
    setVocal: vi.fn(),
  }
  return player
}

function setUp(first: Job, tab: Tab = 'make') {
  const api = {
    loadFile: async (_: Job, type: string) =>
      type === 'metadata' ? new TextEncoder().encode(JSON.stringify(FILE)).buffer : new ArrayBuffer(50),
  } as unknown as BeatApi
  const player = fakePlayer()
  const client = createQueryClient()
  const view = (current: Job, at: Tab) => (
    <ApiContext value={api}>
      <QueryClientProvider client={client}>
        <SongPages
          job={current}
          name="Dark"
          tab={at}
          player={player as unknown as Player}
          volume={1}
          onVolume={() => {}}
          status={null}
        />
      </QueryClientProvider>
    </ApiContext>
  )
  const { rerender, unmount } = render(view(first, tab))
  return { player, unmount, show: (current: Job, at: Tab = 'make') => act(async () => rerender(view(current, at))) }
}

const press = async (name: string) => {
  const button = await screen.findByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled())
  await userEvent.click(button)
}
const parts = () => screen.findByRole('group', { name: 'Parts of the song' })
const lastStart = (player: ReturnType<typeof fakePlayer>) => player.play.mock.lastCall?.slice(2)[0]

test('shows the full song when it is ready', async () => {
  await setUp(PREVIEW).show(DONE)
  expect(screen.getByRole('radio', { name: 'Full song' })).toBeChecked()
})

test('a loop that was started goes on when the song is ready', async () => {
  const { player, show } = setUp(PREVIEW)
  await press('Play')
  expect(player.play).toHaveBeenCalledOnce()
  await show(DONE)
  expect(screen.getByRole('radio', { name: 'Loop' })).toBeChecked()
  expect(player.stop).not.toHaveBeenCalled()
})

test('leaving a song stops it, but not a saved song', () => {
  const other = setUp(PREVIEW)
  other.player.key = 'saved:1'
  other.unmount()
  expect(other.player.stop).not.toHaveBeenCalled()

  const own = setUp(PREVIEW)
  own.player.key = `${PREVIEW.id}:loop`
  own.unmount()
  expect(own.player.stop).toHaveBeenCalled()
})

test('a song starts at its start, and at the part that is chosen', async () => {
  const { player } = setUp(DONE)
  const group = await parts()
  await press('Play')
  expect(lastStart(player)).toBe(0)
  await userEvent.click(within(group).getByRole('button', { name: 'Verse at 0:30' }))
  expect(player.seek).toHaveBeenCalledWith(0.3)
  await press('Stop')
  await userEvent.click(within(group).getByRole('button', { name: 'Hook 2 at 1:10' }))
  expect(player.play).toHaveBeenCalledOnce()
  await press('Play')
  expect(lastStart(player)).toBe(0.7)
})

test('a song plays on when another page is opened, and the chosen part is chosen there too', async () => {
  const { player, show } = setUp(DONE)
  await press('Play')
  await userEvent.click(within(await parts()).getByRole('button', { name: 'Verse at 0:30' }))
  await show(DONE, 'words')
  expect(player.stop).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox', { name: 'Verse at 0:30' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Record from Verse' })).toBeVisible()
})

test('the lyrics begin with the hook, and can be written over the loop', async () => {
  const { player } = setUp(DONE, 'words')
  expect(await screen.findByRole('textbox', { name: 'Hook at 0:10' })).toBeVisible()
  await userEvent.click(screen.getByRole('radio', { name: 'Loop' }))
  await press('Play')
  await userEvent.click(within(await parts()).getByRole('button', { name: 'Verse at 0:30' }))
  expect(screen.getByRole('textbox', { name: 'Verse at 0:30' })).toBeVisible()
  expect(player.seek).not.toHaveBeenCalled()
  expect(player.state).toBe('playing')
})

test('the lyrics go along with the music when that is wanted, but not away from somebody who writes', async () => {
  const { player } = setUp(DONE, 'words')
  const follow = await screen.findByRole('checkbox', { name: 'Follow playback' })
  await press('Play')
  player.position.mockReturnValue(0.35)
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  expect(screen.getByRole('textbox', { name: 'Hook at 0:10' })).toBeVisible()

  await userEvent.click(follow)
  const verse = await screen.findByRole('textbox', { name: 'Verse at 0:30' })
  await userEvent.type(verse, 'gece')
  player.position.mockReturnValue(0.8)
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  expect(verse).toHaveFocus()
  act(() => verse.blur())
  expect(await screen.findByRole('textbox', { name: 'Hook 2 at 1:10' })).toBeVisible()
  expect(player.seek).not.toHaveBeenCalled()
  // The next song, and the next visit, do the same.
  expect(localStorage.getItem('usul-beat-follow')).toBe('on')
})

test('the last part stays open while the music is where nobody raps', async () => {
  localStorage.setItem('usul-beat-follow', 'on')
  const { player } = setUp(DONE, 'words')
  const heard = async (share: number) => {
    player.position.mockReturnValue(share)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  }
  await press('Play')
  await heard(0.02)
  expect(screen.getByRole('textbox', { name: 'Hook at 0:10' })).toBeVisible()
  expect(screen.getByText('Nobody raps in the part Intro. Still open: Hook.')).toBeVisible()
  await heard(0.35)
  expect(screen.queryByText(/Nobody raps/)).toBeNull()
  await heard(0.86)
  expect(screen.getByRole('textbox', { name: 'Verse at 0:30' })).toBeVisible()
  expect(screen.getByText('Nobody raps in the part Break. Still open: Verse.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Record from Verse' })).toBeVisible()
  await heard(0.95)
  expect(screen.getByText('Nobody raps in the part Outro. Still open: Verse.')).toBeVisible()
  // By hand a break can be written.
  await userEvent.click(within(await parts()).getByRole('button', { name: 'Break at 1:25' }))
  await heard(0.95)
  expect(screen.getByRole('textbox', { name: 'Break at 1:25' })).toBeVisible()
})

test('the loop has only one part, so there is nothing to follow', async () => {
  setUp(DONE, 'words')
  const follow = await screen.findByRole('checkbox', { name: 'Follow playback' })
  expect(follow).toBeEnabled()
  await userEvent.click(screen.getByRole('radio', { name: 'Loop' }))
  expect(follow).toBeDisabled()
})
