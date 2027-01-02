import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { BeatApi, Job, Lyrics as Words, SavedSong } from '../api/beatApi.ts'
import { ApiContext } from '../api/context.ts'
import { ApiError } from '../api/errors.ts'
import { createQueryClient } from '../api/queries.ts'
import { job } from '../test/fixtures.ts'
import { Lyrics } from './Lyrics.tsx'
import { typedWords } from './words.ts'

const INFO = {
  bpm: 144,
  key: 'F',
  mode: 'natural_minor',
  seconds: 60,
  sections: [
    { name: 'intro', start: 0, bars: 4 },
    { name: 'hook', start: 7, bars: 4 },
    { name: 'verse_b', start: 14, bars: 8 },
    { name: 'hook_last', start: 28, bars: 4 },
    { name: 'outro', start: 35, bars: 2 },
  ],
}

const [INTRO, HOOK, VERSE, LAST_HOOK] = [0, 1, 2, 3]
const DONE = job({ state: 'COMPLETED' })
let songs: SavedSong[]
/** Keeps songs as the backend does. */
const library = {
  list: async () => songs,
  save: vi.fn(async ({ id, styleId, seed, length }: Job) => {
    songs = [{ id: `saved-${id}`, jobId: id, styleId, seed, length, files: [] } as unknown as SavedSong, ...songs]
  }),
  saveLyrics: vi.fn(async (id: string, lyrics: Words) => {
    songs = songs.map((song) => (song.id === id ? { ...song, lyrics } : song))
  }),
}

async function show(chosen: number, of: Job = DONE, silent: string | null = null) {
  const client = createQueryClient()
  const page = (at: number, heard: string | null) => (
    <ApiContext value={{ library } as unknown as BeatApi}>
      <QueryClientProvider client={client}>
        <Lyrics job={of} info={INFO} chosen={at} silent={heard} />
      </QueryClientProvider>
    </ApiContext>
  )
  const view = render(page(chosen, silent))
  await screen.findByRole('heading', { name: 'Lyrics' })
  return { ...view, choose: (next: number, heard: string | null = null) => view.rerender(page(next, heard)) }
}
const area = (name: string) => screen.getByRole<HTMLTextAreaElement>('textbox', { name })
const bars = (name: string) => within(screen.getByRole('list', { name: `Bars of ${name}` })).getAllByRole('listitem')

beforeEach(() => {
  localStorage.clear()
  songs = []
  typedWords.forget(DONE.id)
  vi.clearAllMocks()
})
afterEach(() => vi.restoreAllMocks())

test('has a line for each bar of the chosen part', async () => {
  const { choose } = await show(HOOK)
  expect(screen.getAllByRole('textbox')).toHaveLength(1)
  expect(bars('Hook at 0:07')).toHaveLength(4)
  // The hook takes the lower half.
  expect(screen.getByText('4 bars of 1.67 s, 7 to 8 syllables each')).toBeInTheDocument()
  choose(VERSE)
  expect(bars('Verse at 0:14')).toHaveLength(8)
  expect(screen.getByText('8 bars of 1.67 s, 7 to 10 syllables each')).toBeInTheDocument()
})

test('says that an intro has no words', async () => {
  await show(INTRO)
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByText(/Nobody raps in this part/)).toBeInTheDocument()
})

test('says what is found in each bar', async () => {
  await show(VERSE)
  await userEvent.type(area('Verse at 0:14'), 'sokaklar hep karanlık{enter}biz bunu yarattık{enter}saat 3')
  const [first, second, third] = bars('Verse at 0:14')
  expect(first).toHaveTextContent('7 syllables')
  expect(second).toHaveTextContent('6 syllables, 1 too few, strong rhyme of 3 syllables with bar 1')
  expect(third).toHaveTextContent('Not counted. Write it as it is said: 3')
})

test('another scheme compares other bars, and another flow has another range', async () => {
  await show(VERSE)
  await userEvent.type(area('Verse at 0:14'), 'duman{enter}deniz{enter}zaman')
  expect(bars('Verse at 0:14')[2]).not.toHaveTextContent('with bar')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rhyme scheme of Verse at 0:14' }), 'ABAB')
  expect(bars('Verse at 0:14')[2]).toHaveTextContent('rhyme with bar 1')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Flow' }), 'Dense')
  expect(screen.getByText('8 bars of 1.67 s, 10 to 13 syllables each')).toBeInTheDocument()
})

test('a line without a bar is named', async () => {
  await show(HOOK)
  await userEvent.type(area('Hook at 0:07'), 'a{enter}b{enter}c{enter}d{enter}zaman')
  expect(bars('Hook at 0:07')).toHaveLength(5)
  expect(bars('Hook at 0:07')[4]).toHaveTextContent('no bar left for this line')
})

test('a later hook can take the text of the first one', async () => {
  const { choose } = await show(HOOK)
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  choose(LAST_HOOK)
  await userEvent.click(screen.getByRole('button', { name: 'Take the text of the first hook' }))
  expect(area('Hook 2 at 0:28')).toHaveValue('bu gece')
  expect(screen.queryByRole('button', { name: 'Take the text of the first hook' })).toBeNull()
})

test('keeps the last part open while nobody raps, and says why', async () => {
  const { choose } = await show(VERSE)
  choose(VERSE, 'Break')
  expect(area('Verse at 0:14')).toBeVisible()
  expect(screen.getByText('Nobody raps in the part Break. Still open: Verse.')).toBeVisible()
  choose(LAST_HOOK)
  expect(screen.queryByText(/Nobody raps/)).toBeNull()
})

test('the text is kept only when it is saved, and the song with it', async () => {
  const { unmount } = await show(HOOK)
  const save = screen.getByRole('button', { name: 'Save song and lyrics' })
  expect(save).toBeDisabled()
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  expect(screen.getByText('Not saved')).toBeVisible()
  expect(library.save).not.toHaveBeenCalled()
  expect(localStorage).toHaveLength(0)
  await userEvent.click(save)
  expect(await screen.findByText('Saved with the song')).toBeVisible()
  expect(songs).toMatchObject([
    { jobId: DONE.id, lyrics: { flow: 'normal', parts: { 1: { title: 'Hook at 0:07', text: 'bu gece', scheme: 'AABB' } } } },
  ])

  await userEvent.type(area('Hook at 0:07'), ' yine')
  await userEvent.click(screen.getByRole('button', { name: 'Save lyrics' }))
  await waitFor(() => expect(songs[0].lyrics?.parts[1].text).toBe('bu gece yine'))
  expect(library.save).toHaveBeenCalledOnce()
  unmount()
  await show(HOOK)
  expect(area('Hook at 0:07')).toHaveValue('bu gece yine')
})

test('what is typed while it is being saved is not saved', async () => {
  await show(HOOK)
  await userEvent.type(area('Hook at 0:07'), 'bu')
  let finish = () => {}
  library.saveLyrics.mockImplementationOnce(async (id, lyrics) => {
    await new Promise<void>((resolve) => (finish = resolve))
    songs = songs.map((song) => (song.id === id ? { ...song, lyrics } : song))
  })
  await userEvent.click(screen.getByRole('button', { name: 'Save song and lyrics' }))
  await userEvent.type(area('Hook at 0:07'), ' gece')
  finish()
  const again = await screen.findByRole('button', { name: 'Save lyrics' })
  await waitFor(() => expect(again).toBeEnabled())
  expect(area('Hook at 0:07')).toHaveValue('bu gece')
  expect(songs[0].lyrics?.parts[1].text).toBe('bu')
})

test('a song that is not ready cannot be saved yet, and its text stays', async () => {
  await show(HOOK, job({ state: 'RENDERING' }))
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  expect(screen.getByRole('button', { name: 'Save song and lyrics' })).toBeDisabled()
  expect(screen.getByText('You can save when the song is ready.')).toBeVisible()
})

test('a song with the same parts can take the saved text, and no other song', async () => {
  const lyrics = { flow: 'calm' as const, parts: { 1: { title: 'Nakarat, 0:07', text: 'bu gece', scheme: 'AABB' as const } } }
  songs = [{ id: 'a', jobId: 'another', styleId: DONE.styleId, seed: 7, length: '2min', files: [], lyrics } as unknown as SavedSong]
  const first = await show(HOOK, job({ id: 'next', state: 'COMPLETED', seed: 8 }))
  expect(screen.queryByRole('button', { name: /earlier lyrics/ })).toBeNull()
  first.unmount()
  await show(HOOK)
  expect(area('Hook at 0:07')).toHaveValue('')
  await userEvent.click(screen.getByRole('button', { name: /earlier lyrics/ }))
  expect(area('Hook at 0:07')).toHaveValue('bu gece')
  expect(screen.getByText('Not saved')).toBeVisible()
})

test('a text from before the save button is offered too', async () => {
  const old = { flow: 'normal', parts: { 1: { text: 'eski', scheme: 'ABAB' } } }
  localStorage.setItem('usul-beat-lyrics:dark-atmos-draft:7:2min', JSON.stringify(old))
  await show(HOOK)
  await userEvent.click(screen.getByRole('button', { name: /earlier lyrics/ }))
  expect(area('Hook at 0:07')).toHaveValue('eski')
  expect(localStorage).toHaveLength(1)
})

test('is deleted only after a question, also from the saved song', async () => {
  await show(HOOK)
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  await userEvent.click(screen.getByRole('button', { name: 'Save song and lyrics' }))
  await screen.findByText('Saved with the song')
  await userEvent.click(screen.getByRole('button', { name: 'Delete text' }))
  expect(area('Hook at 0:07')).toHaveValue('bu gece')
  await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
  expect(area('Hook at 0:07')).toHaveValue('')
  await waitFor(() => expect(songs[0].lyrics?.parts).toEqual({}))
})

test('says when the text could not be saved, and keeps it on the page', async () => {
  await show(HOOK)
  library.saveLyrics.mockRejectedValueOnce(new ApiError(404, { code: 'SAVED_SONG_NOT_FOUND' }))
  await userEvent.type(area('Hook at 0:07'), 'a')
  await userEvent.click(screen.getByRole('button', { name: 'Save song and lyrics' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(area('Hook at 0:07')).toHaveValue('a')
  expect(screen.getByText('Not saved')).toBeVisible()
})

test('ignores what it cannot read', async () => {
  localStorage.setItem('usul-beat-lyrics:dark-atmos-draft:7:2min', '{"flow":"normal"')
  await show(HOOK)
  expect(area('Hook at 0:07')).toHaveValue('')
})
