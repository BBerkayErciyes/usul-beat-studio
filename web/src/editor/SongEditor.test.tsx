import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { beforeEach, expect, test, vi } from 'vitest'
import type { SongEditing } from '../api/beatApi.ts'
import { ApiContext } from '../api/context.ts'
import { createQueryClient } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { job } from '../test/fixtures.ts'
import { drafts } from './draft.ts'
import { notesOf, type Song } from './song.ts'
import { SongEditor } from './SongEditor.tsx'

const { SONG, load } = vi.hoisted(() => ({ SONG: { current: null as unknown }, load: { current: null as unknown } }))
vi.mock('./useEngine.ts', () => ({ useEngine: () => load.current }))

const song = JSON.parse(readFileSync('src/test/song.json', 'utf8')) as Song
const kicks = (of: Song, name: string) => notesOf(of.song.parts.find((part) => part.name === name)!, 'kick')
const makeEdit = vi.fn(async (_id: string, made: Song) => {
  SONG.current = made
  return job({ id: 'edited' })
})

beforeEach(() => {
  drafts.clear()
  makeEdit.mockClear()
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
  const silence = async () => new Float32Array(4)
  const engine = { part: silence, sound: silence, gains: async () => [song.song.gains, song.loop!.gains] }
  load.current = { phase: 'open', engine, opened: { song, generated: song, scale: [0], rolls: [] } }
})

async function removeTheFirstKick(first?: () => Promise<void>): Promise<Song> {
  const player = { key: null, subscribe: () => () => {}, position: () => null, stop: () => {}, hit: () => {} }
  render(
    <ApiContext value={{} as never}>
      <QueryClientProvider client={createQueryClient()}>
        <SongEditor
          job={job({ state: 'COMPLETED' })}
          editing={{ makeEdit } as unknown as SongEditing}
          player={player as unknown as Player}
          title="Dark"
          volume={1}
          onVolume={() => {}}
          isSeen
          chosen={null}
          onPart={() => {}}
          songBar={null}
          onSaved={() => {}}
        />
      </QueryClientProvider>
    </ApiContext>,
  )
  await first?.()
  const drums = screen.getByRole('group', { name: 'Drums' })
  await userEvent.click(within(drums).getAllByRole('button', { name: /^Kick, .*velocity/ })[0])
  await userEvent.click(screen.getByRole('button', { name: 'Make a new song' }))
  await waitFor(() => expect(makeEdit).toHaveBeenCalled())
  return SONG.current as Song
}

test('a change in a hook stays in that hook', async () => {
  const made = await removeTheFirstKick()
  expect(kicks(made, 'hook')).toHaveLength(kicks(song, 'hook').length - 1)
  expect(kicks(made, 'hook_lift')).toEqual(kicks(song, 'hook_lift'))
})

test('or goes to all hooks when that is chosen', async () => {
  const made = await removeTheFirstKick(() => userEvent.click(screen.getByRole('radio', { name: 'All parts named Hook' })))
  expect(kicks(made, 'hook_lift')).toHaveLength(kicks(song, 'hook_lift').length - 1)
})
