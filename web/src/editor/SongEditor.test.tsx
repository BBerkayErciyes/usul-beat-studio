import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import type { ComponentProps } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { SongEditing } from '../api/beatApi.ts'
import { ApiContext } from '../api/context.ts'
import { createQueryClient } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { job } from '../test/fixtures.ts'
import { drafts, unsaved } from './draft.ts'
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
  unsaved.clear()
  PLAYER.playLoop.mockClear()
  makeEdit.mockClear()
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
  const silence = async () => new Float32Array(4)
  const engine = { part: silence, sound: silence, gains: async () => [song.song.gains, song.loop!.gains] }
  load.current = { phase: 'open', engine, opened: { song, generated: song, scale: [0], rolls: [] } }
})

const PLAYER = {
  key: null as string | null,
  subscribe: () => () => {},
  position: (): number | null => null,
  stop: () => {},
  hit: () => {},
  playLoop: vi.fn(async () => {}),
}
const NO_SONG = { bar: null, isOn: false, shareOf: () => null, clipOf: async () => null }
type Changes = { player?: Partial<typeof PLAYER>; song?: Partial<ComponentProps<typeof SongEditor>['song']>; isFollowing?: boolean }

function show({ player, song: changes, isFollowing = false }: Changes = {}) {
  return render(
    <ApiContext value={{} as never}>
      <QueryClientProvider client={createQueryClient()}>
        <SongEditor
          job={job({ state: 'COMPLETED' })}
          editing={{ makeEdit } as unknown as SongEditing}
          player={{ ...PLAYER, ...player } as unknown as Player}
          title="Dark"
          volume={1}
          onVolume={() => {}}
          isSeen
          chosen={null}
          onPart={() => {}}
          song={{ ...NO_SONG, ...changes }}
          versions={null}
          follow={{ isOn: isFollowing, canMove: true, onChange: () => {} }}
          onSaved={() => {}}
        />
      </QueryClientProvider>
    </ApiContext>,
  )
}

const clickTheFirstKick = () =>
  userEvent.click(
    within(screen.getByRole('group', { name: 'Drums' })).getAllByRole('button', { name: /^Kick, .*velocity/ })[0],
  )

async function removeTheFirstKick(first?: () => Promise<void>): Promise<Song> {
  show()
  await first?.()
  await clickTheFirstKick()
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

test('a part can be played before its preview is made, as it is in the song', async () => {
  const part = () => new Promise<never>(() => {})
  load.current = { ...(load.current as object), engine: { part, sound: part, gains: part } }
  const clip = [new Float32Array(2), new Float32Array(2)]
  show({ song: { clipOf: async () => clip } })
  expect(await screen.findByText('Cut from the song, the preview is being made')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Play' }))
  expect(PLAYER.playLoop).toHaveBeenCalledWith(expect.any(String), clip)
  await clickTheFirstKick()
  expect(screen.getByText('The change comes in a moment')).toBeVisible()
})

test('a change counts as unsaved until it is undone', async () => {
  show()
  await clickTheFirstKick()
  expect([...unsaved]).toEqual([job().id])
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect([...unsaved]).toEqual([])
})

const shownBars = () =>
  within(screen.getByRole('group', { name: 'Bars of this part' }))
    .getAllByRole('button', { pressed: true })
    .map((bar) => bar.getAttribute('aria-label'))

test.each([
  [true, ['Bar 5', 'Bar 6']],
  [false, ['Bar 1', 'Bar 2']],
])('the bars go along with the music: %s', async (isFollowing, bars) => {
  // 4.8 of 8 bars.
  show({ song: { isOn: true, shareOf: () => 0.6 }, isFollowing })
  await waitFor(() => expect(shownBars()).toEqual(bars))
})
