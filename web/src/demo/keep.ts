import type { BeatApi, Job, Rating, Ratings, SavedSong, SongLibrary } from '../api/beatApi.ts'
import { ApiError } from '../api/errors.ts'

type SavedType = SavedSong['files'][number]['type']
/** With its sound, because a later version of the generator could make it differently. */
export type StoredSong = Omit<SavedSong, 'files'> & { files: Partial<Record<SavedType, Blob>> }

export interface SavedStore {
  all(): Promise<StoredSong[]>
  get(id: string): Promise<StoredSong | undefined>
  put(song: StoredSong): Promise<unknown>
  delete(id: string): Promise<unknown>
}

const NAME = 'rap-beat-demo-saved'
const SONGS = 'songs'
const RATINGS = 'rap-beat-demo-ratings'
const TYPES: Record<SavedType, string> = { wav: 'audio/wav', loop: 'audio/wav', midi: 'audio/midi' }

/** Songs that somebody saved, in this browser and nowhere else. */
export function savedStore(): SavedStore {
  return {
    all: () => run('readonly', (songs) => songs.getAll() as IDBRequest<StoredSong[]>),
    get: (id) => run('readonly', (songs) => songs.get(id) as IDBRequest<StoredSong | undefined>),
    put: (song) => run('readwrite', (songs) => songs.put(song)),
    delete: (id) => run('readwrite', (songs) => songs.delete(id)),
  }
}

export function demoLibrary(store: SavedStore, loadFile: BeatApi['loadFile']): SongLibrary {
  /** A link keeps its address as long as the song is there. */
  const links = new Map<string, SavedSong['files']>()

  function linksOf({ id, files }: StoredSong): SavedSong['files'] {
    const known = links.get(id)
    if (known) return known
    const made = (Object.entries(files) as [SavedType, Blob][]).map(([type, file]) => ({
      type,
      url: URL.createObjectURL(file),
      contentType: TYPES[type],
      sizeBytes: file.size,
    }))
    links.set(id, made)
    return made
  }

  return {
    list: async () => {
      const songs = await store.all()
      return songs.sort((a, b) => b.savedAt.localeCompare(a.savedAt)).map((song) => ({ ...song, files: linksOf(song) }))
    },
    save: async (job) => {
      const types = (Object.keys(TYPES) as SavedType[]).filter((type) => job.artifacts.some((file) => file.type === type))
      const files = await Promise.all(types.map(async (type) => [type, new Blob([await loadFile(job, type)], { type: TYPES[type] })]))
      await store.put({
        ...recipeOf(job),
        id: job.id,
        savedAt: new Date().toISOString(),
        files: Object.fromEntries(files) as StoredSong['files'],
        edited: job.parentId !== undefined,
      })
    },
    saveLyrics: async (id, lyrics) => {
      const song = await store.get(id)
      if (!song) throw new ApiError(404, { code: 'SAVED_SONG_NOT_FOUND' })
      await store.put({ ...song, lyrics: Object.keys(lyrics.parts).length > 0 ? lyrics : undefined })
    },
    delete: async (id) => {
      await store.delete(id)
      for (const { url } of links.get(id) ?? []) URL.revokeObjectURL(url)
      links.delete(id)
    },
    loadSong: async ({ id }) => {
      const sound = (await store.get(id))?.files.wav
      if (!sound) throw new ApiError(404, { code: 'SAVED_SONG_NOT_FOUND' })
      return sound.arrayBuffer()
    },
  }
}

export function demoRatings(getJob: BeatApi['getJob'], storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): Ratings {
  const read = () => JSON.parse(storage.getItem(RATINGS) ?? '[]') as Rating[]
  return {
    list: async () => read(),
    rate: async (jobId, liked) => {
      const job = await getJob(jobId)
      const others = read().filter((rating) => rating.jobId !== jobId)
      const mine = liked === null ? [] : [{ ...recipeOf(job), liked, ratedAt: new Date().toISOString() }]
      storage.setItem(RATINGS, JSON.stringify([...mine, ...others]))
    },
    // The same form as the export of the backend.
    exportUrl: (ratings) => {
      const content = JSON.stringify({ formatVersion: 1, exportedAt: new Date().toISOString(), ratings })
      return `data:application/json,${encodeURIComponent(content)}`
    },
  }
}

/** What it takes to make a completed song again. */
function recipeOf({ id, styleId, bpm, key, length, seed, modelVersion, layers }: Job) {
  return { jobId: id, styleId: styleId!, bpm: bpm!, key: key!, length: length!, seed, modelVersion, layers: layers ?? {} }
}

async function run<T>(mode: IDBTransactionMode, action: (songs: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(SONGS, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(SONGS, mode)
      const request = action(transaction.objectStore(SONGS))
      // Only now is it on the disk. A full disk ends in an abort.
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}
