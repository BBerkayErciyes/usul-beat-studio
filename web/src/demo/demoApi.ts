import { isFinal, type BeatApi, type FileType, type Job, type JobListener, type SongRequest } from '../api/beatApi.ts'
import { ApiError } from '../api/errors.ts'
import { LIMITS } from '../api/limits.ts'
import type { Song } from '../editor/song.ts'
import { engineFiles } from '../python/files.ts'
import { AUTO } from '../song/form.ts'
import type { BeatStore, StoredBeat } from './beatStore.ts'
import type { DemoData } from './demoData.ts'
import { demoLibrary, demoRatings, type SavedStore } from './keep.ts'
import { GeneratorError, type Generator } from './generator.ts'
import type { MadeSong } from './protocol.ts'

/** A song has some tens of megabytes. Older ones are made again when they are opened. */
const MAX_OPEN = 3
/** Longer songs need too much memory for a browser tab. */
export const DEMO_LENGTHS = ['loop', '2min'] as const

type Files = Partial<Record<FileType, ArrayBuffer>>
type Entry = {
  job: Job
  listeners: Set<JobListener>
  /** Ends when the job is final, and never fails. */
  finished: Promise<void>
  files?: Files
}
type Options = {
  data: () => Promise<DemoData>
  generator: Pick<Generator, 'load' | 'make'>
  store: BeatStore
  saved: SavedStore
}

const TYPES: Record<FileType, string> = {
  midi: 'audio/midi',
  wav: 'audio/wav',
  loop: 'audio/wav',
  stems: 'application/zip',
  metadata: 'application/json',
}
const now = () => new Date().toISOString()

/** The studio without a backend: the Python generator and renderer run in this browser. It makes no stems. */
export function demoApi({ data, generator, store, saved }: Options): BeatApi {
  const entries = new Map<string, Entry>()
  const idsByKey = new Map<string, string>()
  /** Of songs whose files were given up. The page ignores a version that is not newer than the one it knows. */
  const lastVersions = new Map<string, number>()

  function change(entry: Entry, changes: Partial<Job>) {
    entry.job = { ...entry.job, ...changes, version: entry.job.version + 1, updatedAt: now() }
    for (const listener of entry.listeners) listener.onJob(entry.job)
  }

  /** Makes the files of a job. Whatever goes wrong becomes a failed job, like in the full system. */
  function open(job: Job, request: SongRequest, createdAt: string, isNew: boolean, notes?: Song): Entry {
    const entry: Entry = { job, listeners: new Set(), finished: Promise.resolve() }
    entries.set(job.id, entry)
    for (const old of forgetOldest(entries)) lastVersions.set(old.id, old.version)

    const work = async () => {
      await generator.load()
      if (isNew) change(entry, { state: 'GENERATING' })
      const style = (await data()).styles.find((each) => each.id === request.styleId)
      const layers = Object.fromEntries(style?.layers.map(({ id }) => [id, request.layers?.[id] ?? AUTO]) ?? [])
      const payload = {
        styleId: request.styleId,
        length: request.length,
        bpm: request.bpm ?? null,
        key: request.key ?? null,
        seed: job.seed,
        modelVersion: job.modelVersion,
        layers,
        ...(notes && { song: notes }),
      }
      const song = await generator.make(JSON.stringify({ jobId: job.id, payload }), (loop, bpm, key) => {
        entry.files = { loop: loop.slice().buffer }
        change(entry, { state: 'RENDERING', bpm, key, artifacts: artifactsOf(entry.files) })
      })
      // The loop keeps its address, so that a playing or downloading one is not disturbed.
      entry.files = { ...filesOf(song), ...entry.files }
      if (isNew) {
        const { styleId, seed } = payload
        const used = { styleId, seed, layers: job.layers, length: request.length!, bpm: song.bpm, key: song.key }
        await store.put({ id: job.id, createdAt, request: used, parentId: job.parentId, song: notes })
      }
      change(entry, {
        state: 'COMPLETED',
        finishedAt: now(),
        bpm: song.bpm,
        key: song.key,
        artifacts: artifactsOf(entry.files, entry.job.artifacts),
      })
    }
    entry.finished = work().catch((error: unknown) => {
      console.error(error)
      const code = error instanceof GeneratorError ? error.code : 'GENERATION_FAILED'
      change(entry, { state: 'FAILED', finishedAt: now(), error: { code, message: '' } })
    })
    return entry
  }

  /** A song of this visit, or an earlier one, which is made again. */
  async function find(id: string): Promise<Entry> {
    const known = entries.get(id)
    if (known) return known
    const { modelVersion } = await data()
    const stored = await store.get(id)
    // Two requests for the same song can arrive here together.
    const meanwhile = entries.get(id)
    if (meanwhile) return meanwhile
    if (!stored) throw new ApiError(404, { code: 'JOB_NOT_FOUND' })
    const job: Job = { ...jobOf(stored, modelVersion), state: 'RENDERING', version: (lastVersions.get(id) ?? 1) + 1, finishedAt: undefined }
    return open(job, stored.request, stored.createdAt, false, stored.song)
  }

  /** A new job, or the one that the same key has made before. */
  async function add(request: SongRequest, key: string, parentId?: string, notes?: Song): Promise<Job> {
    const { modelVersion, styles } = await data()
    const known = idsByKey.get(key)
    if (known && entries.has(known)) return entries.get(known)!.job
    const style = styles.find((each) => each.id === request.styleId)
    if (!style) throw new ApiError(400, { code: 'UNKNOWN_STYLE' })
    const id = crypto.randomUUID()
    idsByKey.set(key, id)
    const createdAt = now()
    const job: Job = {
      id,
      parentId,
      state: 'QUEUED',
      attempt: 1,
      version: 0,
      styleId: style.id,
      bpm: request.bpm,
      key: request.key,
      length: request.length ?? '2min',
      layers: request.layers ?? {},
      filesDeleted: false,
      seed: request.seed ?? newSeed(),
      modelVersion,
      createdAt,
      updatedAt: createdAt,
      artifacts: [],
    }
    return open(job, { ...request, length: request.length ?? '2min' }, createdAt, true, notes).job
  }

  const getJob = async (id: string) => (await find(id)).job
  const loadFile: BeatApi['loadFile'] = async (job, type) => {
    const entry = await find(job.id)
    if (!entry.files?.[type]) await entry.finished
    const file = entry.files?.[type]
    if (!file) throw new ApiError(404, { code: 'ARTIFACT_NOT_FOUND' })
    return file
  }

  return {
    listStyles: async () => (await data()).styles,
    listJobs: async (size) => {
      const { modelVersion } = await data()
      const stored = await store.newest(size)
      const ids = new Set(stored.map(({ id }) => id))
      // Unfinished and failed ones are not stored.
      const others = [...idsByKey.values()].flatMap((id) => (ids.has(id) ? [] : (entries.get(id)?.job ?? [])))
      return [...others, ...stored.map((beat) => jobOf(beat, modelVersion))]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, size)
    },
    getJob,
    createJob: (request, key) => add(request, key),
    followJob: (id, listener) => {
      const entry = entries.get(id)
      if (!entry) {
        listener.onError(new ApiError(404, { code: 'JOB_NOT_FOUND' }))
        return () => {}
      }
      listener.onConnection(true)
      listener.onJob(entry.job)
      if (!isFinal(entry.job)) entry.listeners.add(listener)
      return () => void entry.listeners.delete(listener)
    },
    loadFile,
    library: demoLibrary(saved, loadFile),
    ratings: demoRatings(getJob),
    editor: {
      engine: async () => engineFiles(await data(), document.baseURI),
      loadNotes: async (id) => {
        const song = (await store.get(id))?.song
        if (!song) throw new ApiError(404, { code: 'SONG_NOT_EDITED' })
        return song
      },
      makeEdit: async (id, song, key) => {
        const stored = await store.get(id)
        if (!stored) throw new ApiError(404, { code: 'JOB_NOT_FOUND' })
        return add(stored.request, key, id, song)
      },
    },
  }
}

function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] % (LIMITS.seed.max + 1)
}

/** Returns the jobs whose files are gone. */
function forgetOldest(entries: Map<string, Entry>): Job[] {
  const finished = [...entries.values()].filter(({ job }) => isFinal(job))
  const old = finished.slice(0, Math.max(0, entries.size - MAX_OPEN)).map(({ job }) => job)
  for (const job of old) {
    entries.delete(job.id)
    for (const { url } of job.artifacts) URL.revokeObjectURL(url)
  }
  return old
}

function filesOf({ midi, wav, loop, file }: MadeSong): Files {
  return {
    midi: midi.slice().buffer,
    wav: wav.slice().buffer,
    ...(loop && { loop: loop.slice().buffer }),
    metadata: new TextEncoder().encode(file).buffer,
  }
}

/** `known` has the ones that keep their address. */
function artifactsOf(files: Files, known: Job['artifacts'] = []): Job['artifacts'] {
  return (Object.entries(files) as [FileType, ArrayBuffer][]).map(
    ([type, content]) =>
      known.find((artifact) => artifact.type === type) ?? {
        type,
        contentType: TYPES[type],
        sizeBytes: content.byteLength,
        url: URL.createObjectURL(new Blob([content], { type: TYPES[type] })),
      },
  )
}

function jobOf({ id, createdAt, request, parentId }: StoredBeat, modelVersion: string): Job {
  const { styleId, bpm, key, length, seed, layers } = request
  return {
    id,
    parentId,
    state: 'COMPLETED',
    attempt: 1,
    version: 3,
    styleId,
    bpm,
    key,
    length,
    // A song from before there were choices has none.
    layers: layers ?? {},
    filesDeleted: false,
    seed,
    modelVersion,
    createdAt,
    updatedAt: createdAt,
    finishedAt: createdAt,
    artifacts: [],
  }
}
