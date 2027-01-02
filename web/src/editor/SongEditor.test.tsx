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
import { notesOf, type Note, type Part, type Song } from './song.ts'
import { SongEditor } from './SongEditor.tsx'

const { SONG, load } = vi.hoisted(() => ({ SONG: { current: null as unknown }, load: { current: null as unknown } }))
vi.mock('./useEngine.ts', () => ({ useEngine: () => load.current }))

const song = JSON.parse(readFileSync('src/test/song.json', 'utf8')) as Song
/** The hook has a melody and a texture, the verse has neither. */
const MELODY: Note[] = [
  [0, 480, 66, 100, '', false, 0],
  [1920, 960, 69, 90, '', false, 0],
]
const withMusic = (part: Part): Part => (part.name === 'hook' ? { ...part, tracks: { ...part.tracks, lead: MELODY, haze: [[0, 1920, 66, 100, '', false, 0]] } } : part)
const SONG_WITH_MUSIC: Song = { ...song, song: { ...song.song, parts: song.song.parts.map(withMusic) }, loop: { ...song.loop!, parts: song.loop!.parts.map(withMusic) } }
const ROWS = [
  { track: 'lead', layer: 'melody', sound: 'organ' },
  { track: 'counter', layer: 'counter', sound: 'glass' },
  { track: 'haze', layer: 'texture', sound: 'haze' },
]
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
  load.current = { phase: 'open', engine, opened: { song: SONG_WITH_MUSIC, generated: SONG_WITH_MUSIC, scale: [1, 2, 4, 6, 8, 9, 11], rolls: [], layers: SONG_WITH_MUSIC.song.parts.map(() => ROWS) } }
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

const openMelody = async () => userEvent.click(screen.getByRole('button', { name: /^Melody Organ/ }))
const melody = () => screen.getAllByRole('button', { name: /velocity/ }).map((note) => note.getAttribute('aria-label'))
const make = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Make a new song' }))
  await waitFor(() => expect(makeEdit).toHaveBeenCalled())
  return (SONG.current as Song).song.parts[0]
}

test('everything that plays in a part is listed, also what is silent there', () => {
  show()
  const playing = within(screen.getByRole('group', { name: 'What plays in this part' }))
  expect(playing.getAllByRole('button').map((each) => each.textContent)).toEqual(['Drums  ', '808 Warm bass guitar ', 'Melody Organ ', 'Counter melody Glass silent here'])
  expect(screen.getByRole('switch', { name: /Texture/ })).toBeChecked()
  expect(screen.getByRole('switch', { name: /Cymbal at the start/ })).toBeChecked()
})

test('the melody is changed with the keys alone', async () => {
  show()
  await openMelody()
  const cursor = within(screen.getByRole('group', { name: 'Notes' })).getAllByRole('button')[0]
  cursor.focus()
  // The cursor starts at the height of the second note. Down to the first one, then the note goes up in the key, later, and louder.
  while (!cursor.getAttribute('aria-label')!.startsWith('F#4')) await userEvent.keyboard('{ArrowDown}')
  await userEvent.keyboard('{Control>}{ArrowUp}{ArrowRight}{/Control}{Shift>}{ArrowUp}{/Shift}')
  expect(melody()).toContain('G#4, 1, 1, 2, velocity 105')
  // A new note with Enter, and it is gone with the same key.
  await userEvent.keyboard('{ArrowUp}{Enter}')
  const count = melody().length
  await userEvent.keyboard('{Enter}')
  expect(melody().length).toBeLessThan(count)
  const hook = await make()
  expect(notesOf(hook, 'lead').map((note) => note[2])).toEqual([68, 69])
  expect(notesOf(hook, '808')).toEqual(notesOf(song.song.parts[0], '808'))
})

test('a layer goes back to what was generated', async () => {
  show()
  await openMelody()
  within(screen.getByRole('group', { name: 'Notes' })).getAllByRole('button')[0].focus()
  await userEvent.keyboard('{Control>}a{/Control}{Delete}')
  expect(screen.getByRole('button', { name: /^Melody Organ silent here/ })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'This layer as generated' }))
  expect([...unsaved]).toEqual([])
})

test('texture and transitions are switched, and a switch can be undone', async () => {
  show()
  await userEvent.click(screen.getByRole('switch', { name: /Texture/ }))
  await userEvent.click(screen.getByRole('switch', { name: /Cymbal at the start/ }))
  expect(screen.getByRole('switch', { name: /Texture/ })).not.toBeChecked()
  const hook = await make()
  expect(notesOf(hook, 'haze')).toEqual([])
  expect(hook.start).toEqual([])
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect([...unsaved]).toEqual([])
})
