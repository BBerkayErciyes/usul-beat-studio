import { describe, expect, test, vi } from 'vitest'
import type { Job } from '../api/beatApi.ts'
import type { Song } from '../editor/song.ts'
import { memoryStore, type BeatStore } from './beatStore.ts'
import { demoApi } from './demoApi.ts'
import type { DemoData } from './demoData.ts'
import type { SavedStore } from './keep.ts'
import { GeneratorError, type OnLoop } from './generator.ts'
import type { MadeSong } from './protocol.ts'

const DATA: DemoData = {
  modelVersion: 'song-v3',
  styles: [{ id: 'dark', name: 'Dark', tempo: { min: 136, max: 152 }, mode: 'harmonic_minor', layers: [{ id: 'kick', sounds: ['kick-boom'] }, { id: 'pad', sounds: [] }] }],
  python: { path: 'pyodide/', bytes: 1 },
  core: 'core.zip',
}

const bytes = (text: string) => new TextEncoder().encode(text)

const SONG: MadeSong = {
  midi: bytes('midi'),
  wav: bytes('song'),
  loop: bytes('loop'),
  file: '{"format_version": 5}',
  bpm: 144,
  key: 'F',
}

function setUp(store: BeatStore = memoryStore()) {
  URL.createObjectURL = () => 'blob:file'
  URL.revokeObjectURL = () => {}
  const make = vi.fn(async (message: string, onLoop: OnLoop) => {
    void message
    void onLoop
    return SONG
  })
  const api = demoApi({ data: async () => DATA, generator: { load: async () => {}, make }, store, saved: {} as SavedStore })
  return { api, make, store }
}

const finished = async (api: ReturnType<typeof setUp>['api'], job: Job) => {
  await api.loadFile(job, 'midi').catch(() => {})
  return api.getJob(job.id)
}

describe('an edited song', () => {
  const NOTES = { formatVersion: 1 } as unknown as Song

  test('is a new one with its notes, also after the page was loaded again', async () => {
    const { api, make, store } = setUp()
    const original = await finished(api, await api.createJob({ styleId: 'dark', length: 'loop', seed: 7 }, 'a'))
    const queued = await api.editor!.makeEdit(original.id, NOTES, 'b')
    expect((await api.editor!.makeEdit(original.id, NOTES, 'b')).id).toBe(queued.id)
    const edited = await finished(api, queued)
    expect(edited).toMatchObject({ state: 'COMPLETED', parentId: original.id, seed: 7, bpm: 144, key: 'F' })
    expect(JSON.parse(make.mock.calls[1][0]).payload).toMatchObject({ bpm: 144, key: 'F', song: NOTES })
    expect(JSON.parse(make.mock.calls[0][0]).payload).not.toHaveProperty('song')

    const later = setUp(store)
    await finished(later.api, edited)
    expect(JSON.parse(later.make.mock.calls[0][0]).payload.song).toEqual(NOTES)
    expect((await later.api.listJobs(5)).find(({ id }) => id === edited.id)?.parentId).toBe(original.id)
    expect(await later.api.editor!.loadNotes(edited.id)).toEqual(NOTES)
    await expect(later.api.editor!.loadNotes(original.id)).rejects.toMatchObject({ code: 'SONG_NOT_EDITED' })
  })
})

describe('the demo', () => {
  test('makes a song with the tempo and key that the seed chose', async () => {
    const { api, make } = setUp()
    const queued = await api.createJob({ styleId: 'dark', length: '2min', seed: 7 }, 'key')
    expect(queued).toMatchObject({ state: 'QUEUED', seed: 7, length: '2min' })

    const job = await finished(api, queued)
    expect(job).toMatchObject({ state: 'COMPLETED', bpm: 144, key: 'F' })
    expect(job.artifacts.map(({ type }) => type)).toEqual(['midi', 'wav', 'loop', 'metadata'])
    expect(new TextDecoder().decode(await api.loadFile(job, 'loop'))).toBe('loop')
    expect(JSON.parse(make.mock.calls[0][0]).payload).toMatchObject({ bpm: null, key: null, seed: 7 })
  })

  test('gives the loop while the song is still being rendered', async () => {
    const { api, make } = setUp()
    let finish = () => {}
    make.mockImplementationOnce(async (_, onLoop) => {
      onLoop(bytes('early'), 144, 'F')
      await new Promise<void>((resolve) => (finish = resolve))
      return SONG
    })
    const job = await api.createJob({ styleId: 'dark', length: '2min' }, 'key')
    expect(new TextDecoder().decode(await vi.waitFor(async () => {
      expect((await api.getJob(job.id)).state).toBe('RENDERING')
      return api.loadFile(job, 'loop')
    }))).toBe('early')
    const early = await api.getJob(job.id)
    expect(early.artifacts.map(({ type }) => type)).toEqual(['loop'])
    // A voice over the loop, and the names of the files, belong to this tempo and key.
    expect(early).toMatchObject({ bpm: 144, key: 'F' })
    finish()
    const done = await finished(api, job)
    expect(done.state).toBe('COMPLETED')
    expect(done.artifacts.map(({ type }) => type)).toEqual(['midi', 'wav', 'loop', 'metadata'])
  })

  test('sends every layer, and remembers the chosen ones', async () => {
    const { api, make, store } = setUp()
    const layers = { kick: 'kick-boom' }
    const job = await finished(api, await api.createJob({ styleId: 'dark', length: 'loop', layers }, 'key'))
    expect(JSON.parse(make.mock.calls[0][0]).payload.layers).toEqual({ kick: 'kick-boom', pad: 'auto' })
    expect(await setUp(store).api.listJobs(5)).toMatchObject([{ id: job.id, layers }])
  })

  test('the same key never makes a second song', async () => {
    const { api } = setUp()
    const first = await api.createJob({ styleId: 'dark', length: 'loop' }, 'key')
    const second = await api.createJob({ styleId: 'dark', length: 'loop' }, 'key')
    expect(second.id).toBe(first.id)
  })

  test('makes an earlier song again, with what was used then', async () => {
    const { api, store } = setUp()
    const first = await finished(api, await api.createJob({ styleId: 'dark', length: '2min' }, 'key'))

    const later = setUp(store)
    expect(await later.api.listJobs(5)).toMatchObject([{ id: first.id, seed: first.seed, bpm: 144 }])
    await later.api.loadFile(await later.api.getJob(first.id), 'wav')
    expect(JSON.parse(later.make.mock.calls[0][0]).payload).toMatchObject({ bpm: 144, key: 'F', seed: first.seed })
  })

  test('a song that was made again is newer than what the page knows, so its new files are used', async () => {
    const { api } = setUp()
    const first = await finished(api, await api.createJob({ styleId: 'dark', length: 'loop' }, 'first'))
    for (const key of ['a', 'b', 'c', 'd']) {
      await finished(api, await api.createJob({ styleId: 'dark', length: 'loop' }, key))
    }
    const again = await api.getJob(first.id)
    expect(again.state).toBe('RENDERING')
    expect(again.version).toBeGreaterThan(first.version)
  })

  test('a generator that fails makes a failed job', async () => {
    const { api, make } = setUp()
    make.mockRejectedValueOnce(new GeneratorError('GENERATION_FAILED', 'no'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    const job = await finished(api, await api.createJob({ styleId: 'dark', length: 'loop' }, 'key'))
    expect(job).toMatchObject({ state: 'FAILED', error: { code: 'GENERATION_FAILED' } })
  })

  test('refuses a style that it does not have, and does not know other songs', async () => {
    const { api } = setUp()
    await expect(api.createJob({ styleId: 'waltz', length: 'loop' }, 'key')).rejects.toMatchObject({
      code: 'UNKNOWN_STYLE',
    })
    await expect(api.getJob(crypto.randomUUID())).rejects.toMatchObject({ status: 404 })
  })
})
