import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { BeatApi, Job, SongRequest } from '../api/beatApi.ts'
import { ApiContext } from '../api/context.ts'
import { ApiError } from '../api/errors.ts'
import { unsaved } from '../editor/draft.ts'
import { createQueryClient } from '../api/queries.ts'
import { NO_WORDS, typedWords } from '../lyrics/words.ts'
import { job } from '../test/fixtures.ts'
import { Studio } from './Studio.tsx'

vi.mock('../audio/player.ts', async (original) => ({
  ...(await original<object>()),
  Player: class {
    key = null
    state = 'stopped'
    subscribe = () => () => {}
    stop() {}
    position() {}
    setVolume() {}
    dispose() {}
  },
}))

const LAYERS = ['kick', 'pad']
const STYLE = {
  id: 'dark-atmos-draft',
  name: 'Dark',
  tempo: { min: 136, max: 152 },
  mode: 'phrygian',
  layers: [
    { id: 'rhythm', sounds: ['classic'] },
    { id: 'finish', sounds: ['polished'] },
    ...LAYERS.map((id) => ({ id, sounds: [] })),
  ],
}

beforeEach(() => {
  history.replaceState(null, '', '/')
  vi.stubGlobal('scrollTo', () => {})
  // jsdom has no dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
})

/** `answer` is what the server says to a request. */
async function turnEverythingOff(answer: (request: SongRequest) => Promise<Job>) {
  const createJob = vi.fn(answer)
  const jobs = new Map<string, Job>()
  const api = {
    listStyles: async () => [STYLE],
    listJobs: async () => [],
    getJob: async (id: string) => jobs.get(id)!,
    followJob: () => () => {},
    createJob: async (request: SongRequest) => {
      const made = await createJob(request)
      jobs.set(made.id, made)
      return made
    },
  }
  render(
    <ApiContext value={api as unknown as BeatApi}>
      <QueryClientProvider client={createQueryClient()}>
        <Studio />
      </QueryClientProvider>
    </ApiContext>,
  )
  for (const name of ['Kick', 'Pad']) await choose(name, 'off')
  await userEvent.click(screen.getByRole('button', { name: 'Make song' }))
  return createJob
}
/** The row of a setting, with what it is set to. */
const row = (name: string) => screen.findByRole('button', { name: new RegExp(`^${name}: (?!back to auto)`) })
async function choose(name: string, option: string) {
  await userEvent.click(await row(name))
  await userEvent.click(within(screen.getByRole('dialog', { name })).getByRole('button', { name: new RegExp(`^${option}`) }))
}

test('after the warning that every layer was off, all are back on auto and the mix stays', async () => {
  const createJob = await turnEverythingOff(async () => {
    throw new ApiError(400, { code: 'NOTHING_TO_PLAY' })
  })
  expect(await screen.findByRole('alert')).toHaveTextContent('They are back on auto')
  for (const name of ['Kick', 'Pad']) expect(await row(name)).toHaveAccessibleName(`${name}: auto`)
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: 'Make song' }))
  expect(createJob).toHaveBeenLastCalledWith(expect.objectContaining({ layers: { finish: 'polished' } }))
})

test('a song that failed because what was left is silent is tried again on auto, with its seed', async () => {
  const createJob = await turnEverythingOff(async (request) =>
    job({ layers: request.layers, state: 'FAILED', error: { code: 'GENERATION_FAILED', message: '' } }),
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Try again with all layers on auto' }))
  for (const name of ['Kick', 'Pad']) expect(await row(name)).toHaveAccessibleName(`${name}: auto`)
  expect(createJob).toHaveBeenLastCalledWith(expect.objectContaining({ seed: 7, layers: { finish: 'polished' } }))
})

test('the tabs keep the song in the address, and the arrows only move between them', async () => {
  const api = { listStyles: async () => [STYLE], listJobs: async () => [], getJob: async () => job(), followJob: () => () => {} }
  history.replaceState(null, '', `/?beat=${job().id}`)
  render(
    <ApiContext value={api as unknown as BeatApi}>
      <QueryClientProvider client={createQueryClient()}>
        <Studio />
      </QueryClientProvider>
    </ApiContext>,
  )
  expect(await screen.findByRole('heading', { name: 'Dark' })).toBeVisible()
  await userEvent.click(screen.getByRole('tab', { name: 'Lyrics and vocals' }))
  expect(location.search).toBe(`?beat=${job().id}&tab=words`)
  expect(screen.getByRole('tabpanel', { name: 'Lyrics and vocals' })).toHaveTextContent('This page opens when the song is ready.')
  await userEvent.keyboard('{ArrowLeft}')
  expect(screen.getByRole('tab', { name: 'Editor' })).toHaveFocus()
  expect(location.search).toContain('tab=words')
  await userEvent.click(screen.getByRole('tab', { name: 'Generator' }))
  expect(location.search).toBe(`?beat=${job().id}`)
})

test('the other pages say what to do while no song is open', async () => {
  history.replaceState(null, '', '/?tab=edit')
  const api = { listStyles: async () => [STYLE], listJobs: async () => [] }
  render(
    <ApiContext value={api as unknown as BeatApi}>
      <QueryClientProvider client={createQueryClient()}>
        <Studio />
      </QueryClientProvider>
    </ApiContext>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Go to the generator' }))
  expect(screen.getByRole('button', { name: 'Make song' })).toBeVisible()
})

test('asks before a new song takes the place of one with unsaved notes', async () => {
  const createJob = vi.fn(async () => job({ id: '4f2b8c1a-9d4e-4f6a-8b2c-1e5d7a9c0b3f', seed: 8 }))
  const api = {
    listStyles: async () => [STYLE],
    listJobs: async () => [],
    getJob: async () => job(),
    followJob: () => () => {},
    createJob,
  }
  history.replaceState(null, '', `/?beat=${job().id}`)
  render(
    <ApiContext value={api as unknown as BeatApi}>
      <QueryClientProvider client={createQueryClient()}>
        <Studio />
      </QueryClientProvider>
    </ApiContext>,
  )
  await screen.findByRole('heading', { name: 'Dark' })
  unsaved.add(job().id)
  const make = screen.getByRole('button', { name: 'Make song' })
  await userEvent.click(make)
  expect(screen.getByRole('dialog', { name: 'Your changes are not a song yet' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Back to the editor' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(location.search).toContain('tab=edit')
  expect(createJob).not.toHaveBeenCalled()

  await userEvent.click(screen.getByRole('tab', { name: 'Generator' }))
  await userEvent.click(make)
  await userEvent.click(screen.getByRole('button', { name: 'Go on without them' }))
  expect(createJob).toHaveBeenCalledOnce()
  expect(await screen.findByText(/seed 8/)).toBeVisible()
  expect(unsaved.size).toBe(0)
})

test('asks before lyrics are lost, and deletes them only when the next song is there', async () => {
  const answers = [Promise.reject(new ApiError(503, {})), Promise.resolve(job({ id: '4f2b8c1a-9d4e-4f6a-8b2c-1e5d7a9c0b3f', seed: 8 }))]
  answers[0].catch(() => {})
  const api = {
    listStyles: async () => [STYLE],
    listJobs: async () => [],
    getJob: async () => job(),
    followJob: () => () => {},
    createJob: vi.fn(() => answers.shift()!),
  }
  history.replaceState(null, '', `/?beat=${job().id}`)
  render(
    <ApiContext value={api as unknown as BeatApi}>
      <QueryClientProvider client={createQueryClient()}>
        <Studio />
      </QueryClientProvider>
    </ApiContext>,
  )
  await screen.findByRole('heading', { name: 'Dark' })
  typedWords.set(job().id, { ...NO_WORDS, parts: { 1: { title: 'Hook', text: 'bu gece', scheme: 'AABB' } } }, undefined)
  const make = screen.getByRole('button', { name: 'Make song' })
  await userEvent.click(make)
  expect(screen.getByRole('dialog', { name: 'Your lyrics are not saved' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Back to the lyrics' }))
  expect(location.search).toContain('tab=words')
  expect(api.createJob).not.toHaveBeenCalled()

  await userEvent.click(screen.getByRole('tab', { name: 'Generator' }))
  await userEvent.click(make)
  await userEvent.click(screen.getByRole('button', { name: 'Go on without them' }))
  // No song was made, so nothing was replaced.
  const again = await screen.findByRole('button', { name: 'Try again' })
  expect(typedWords.unsaved(job().id)).toBeDefined()
  await userEvent.click(again)
  expect(await screen.findByText(/seed 8/)).toBeVisible()
  expect(typedWords.get(job().id)).toBeUndefined()
})
