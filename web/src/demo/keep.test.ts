import { expect, test } from 'vitest'
import type { Job, Rating } from '../api/beatApi.ts'
import { demoLibrary, demoRatings, type SavedStore, type StoredSong } from './keep.ts'

const JOB = {
  id: 'one', styleId: 'dark', bpm: 144, key: 'F', length: '2min', seed: 7, modelVersion: 'song-v3', layers: { kick: 'kick-boom' },
  artifacts: [{ type: 'midi' }, { type: 'wav' }, { type: 'loop' }, { type: 'metadata' }],
} as unknown as Job

function songs(): SavedStore {
  const all = new Map<string, StoredSong>()
  return {
    all: async () => [...all.values()],
    get: async (id) => all.get(id),
    put: async (song) => all.set(song.id, song),
    delete: async (id) => all.delete(id),
  }
}

function storage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) }
}

test('a saved song keeps its sound until it is deleted', async () => {
  let made = 0
  const revoked: string[] = []
  URL.createObjectURL = () => `blob:${made++}`
  URL.revokeObjectURL = (url) => void revoked.push(url)
  const store = songs()
  const library = demoLibrary(store, async (_, type) => new TextEncoder().encode(type).buffer)

  await library.save(JOB)
  const [saved] = await library.list()
  expect(saved).toMatchObject({ jobId: 'one', bpm: 144, key: 'F', seed: 7, layers: { kick: 'kick-boom' }, edited: false })
  expect(saved.files.map(({ type }) => type)).toEqual(['wav', 'loop', 'midi'])
  expect((await library.list())[0].files).toBe(saved.files)

  const lyrics = { flow: 'calm' as const, parts: { 1: { title: 'Hook', text: 'bu gece', scheme: 'AABB' as const } } }
  await library.saveLyrics('one', lyrics)
  expect((await library.list())[0].lyrics).toEqual(lyrics)
  await library.saveLyrics('one', { flow: 'calm', parts: {} })
  expect((await library.list())[0].lyrics).toBeUndefined()
  await expect(library.saveLyrics('two', lyrics)).rejects.toMatchObject({ code: 'SAVED_SONG_NOT_FOUND' })

  // Another visit has only what was stored.
  const later = demoLibrary(store, () => Promise.reject(new Error('gone')))
  expect(new TextDecoder().decode(await later.loadSong((await later.list())[0]))).toBe('wav')

  await library.save({ ...JOB, id: 'two', parentId: 'one' })
  expect((await library.list()).find(({ id }) => id === 'two')?.edited).toBe(true)
  await library.delete('one')
  expect(revoked).toEqual(saved.files.map(({ url }) => url))
  expect((await library.list()).map(({ id }) => id)).toEqual(['two'])
  await expect(library.loadSong(saved)).rejects.toMatchObject({ code: 'SAVED_SONG_NOT_FOUND' })
})

test('a rating is replaced, taken back and exported in the form of the backend', async () => {
  const ratings = demoRatings(async (id) => ({ ...JOB, id }), storage())
  await ratings.rate('one', true)
  await ratings.rate('two', true)
  await ratings.rate('one', false)
  const all = await ratings.list()
  expect(all.map(({ jobId, liked }) => [jobId, liked])).toEqual([['one', false], ['two', true]])
  const file = JSON.parse(decodeURIComponent(ratings.exportUrl(all).replace('data:application/json,', ''))) as { ratings: Rating[] }
  expect(file).toMatchObject({ formatVersion: 1, ratings: all })
  expect(file.ratings[0]).toMatchObject({ styleId: 'dark', bpm: 144, seed: 7, modelVersion: 'song-v3', layers: { kick: 'kick-boom' } })
  await ratings.rate('one', null)
  expect((await ratings.list()).map(({ jobId }) => jobId)).toEqual(['two'])
})
