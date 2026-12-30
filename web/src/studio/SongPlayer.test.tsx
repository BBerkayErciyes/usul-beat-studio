import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { BeatApi, Job } from '../api/beatApi.ts'
import { ApiContext } from '../api/context.ts'
import { createQueryClient } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { job } from '../test/fixtures.ts'
import { SongPlayer } from './SongPlayer.tsx'

const artifact = (type: 'loop' | 'wav' | 'midi') => ({ type, url: `/${type}`, contentType: 'x' })
const PREVIEW = job({ state: 'RENDERING', artifacts: [artifact('loop')] })
const DONE = job({ state: 'COMPLETED', version: 2, artifacts: [artifact('midi'), artifact('wav'), artifact('loop')] })

function setUp() {
  const api = { loadFile: async () => new ArrayBuffer(1) } as unknown as BeatApi
  const player = {
    key: null as string | null,
    state: 'stopped',
    subscribe: () => () => {},
    position: () => null,
    stop: vi.fn(),
    play: vi.fn(async () => {}),
    setVocal: vi.fn(),
  }
  const client = createQueryClient()
  const view = (current: Job) => (
    <ApiContext value={api}>
      <QueryClientProvider client={client}>
        <SongPlayer job={current} player={player as unknown as Player} volume={1} onVolume={() => {}} />
      </QueryClientProvider>
    </ApiContext>
  )
  const { rerender, unmount } = render(view(PREVIEW))
  return { player, unmount, finish: () => rerender(view(DONE)) }
}

test('shows the full song when it is ready', () => {
  setUp().finish()
  expect(screen.getByRole('radio', { name: 'Full song' })).toBeChecked()
})

test('a loop that was started goes on when the song is ready', async () => {
  const { player, finish } = setUp()
  await userEvent.click(await screen.findByRole('button', { name: 'Play' }))
  expect(player.play).toHaveBeenCalledOnce()
  finish()
  expect(screen.getByRole('radio', { name: 'Loop' })).toBeChecked()
  expect(player.stop).not.toHaveBeenCalled()
})

test('leaving a song stops it, but not a saved song', () => {
  const { player, unmount } = setUp()
  player.key = 'saved:1'
  unmount()
  expect(player.stop).not.toHaveBeenCalled()

  const own = setUp()
  own.player.key = `${PREVIEW.id}:loop`
  own.unmount()
  expect(own.player.stop).toHaveBeenCalled()
})
