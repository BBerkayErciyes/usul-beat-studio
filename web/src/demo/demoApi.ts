import { isFinal, type BeatApi, type Job, type JobListener, type SavedEdit, type Tempo } from '../api/beatApi.ts'
import { ApiError } from '../api/errors.ts'
import { LIMITS } from '../api/limits.ts'
import { decodeKit, type KitDescription } from '../audio/kit.ts'
import { renderPreview, TakeBuffers } from '../audio/preview.ts'
import { encodeWav } from '../audio/wav.ts'
import { parseBeatFile } from '../beat/beatFile.ts'
import { BARS } from '../beat/pattern.ts'
import { presetAfterChange } from '../beat/preset.ts'
import { quartersPerMinute } from '../settings/settings.ts'
import type { BeatStore, StoredBeat } from './beatStore.ts'
import { loadFrom, type DemoData } from './demoData.ts'
import { GeneratorError, type Generator } from './generator.ts'

/** Each has a WAV file of about five megabytes. */
const MAX_OPEN = 30

type Files = { midi: ArrayBuffer; metadata: ArrayBuffer; wav: ArrayBuffer }
type Entry = {
  job: Job
  listeners: Set<JobListener>
  /** Ends when the job is final, and never fails. */
  finished: Promise<void>
  files?: Files
  edit?: SavedEdit
}
/** The part of beat.json that describes the job. */
type Content = {
  generator_version: string
  edit: { parent_job_id: string } | null
  parameters: Pick<Job, 'tempo' | 'seed' | 'density' | 'variation' | 'groove'> & { usul: string }
  template: { verified_by_musician: boolean }
  kit: { name: string }
  preset: { id: string } | null
  /** Format 3 has none. */
  drums?: Job['drums'] | null
  timing: { meter: string }
}
type Parameters = Pick<Job, 'usulId' | 'tempo' | 'seed' | 'density' | 'variation' | 'groove'>
type Options = {
  data: () => Promise<DemoData>
  generator: Pick<Generator, 'load' | 'make'>
  store: BeatStore
  /** The WAV file of a beat.json. */
  render: (file: ArrayBuffer) => Promise<ArrayBuffer>
}

const encode = (text: string) => new TextEncoder().encode(text).buffer
const now = () => new Date().toISOString()

/** The studio without a backend: the Python generator runs in this browser, and so does the renderer. */
export function demoApi({ data, generator, store, render }: Options): BeatApi {
  const entries = new Map<string, Entry>()
  const idsByKey = new Map<string, string>()

  function change(entry: Entry, changes: Partial<Job>) {
    entry.job = { ...entry.job, ...changes, version: entry.job.version + 1, updatedAt: now() }
    for (const listener of entry.listeners) listener.onJob(entry.job)
  }

  /** Runs the work of a job. Whatever goes wrong becomes a failed job, like in the full system. */
  function open(job: Job, work: (entry: Entry) => Promise<void>, edit?: SavedEdit): Entry {
    const entry: Entry = { job, listeners: new Set(), finished: Promise.resolve(), edit }
    entries.set(job.id, entry)
    forgetOldest(entries)
    entry.finished = work(entry).catch((error: unknown) => {
      console.error(error)
      const code = error instanceof GeneratorError ? error.code : 'RENDERING_FAILED'
      change(entry, { state: 'FAILED', finishedAt: now(), error: { code, message: '' } })
    })
    return entry
  }

  /** Renders the audio and completes the job. */
  async function finish(entry: Entry, midi: Uint8Array<ArrayBuffer>, text: string): Promise<string> {
    const wav = await render(encode(text))
    const file = withChecksum(text, await sha256(wav))
    entry.files = { midi: midi.slice().buffer, metadata: encode(file), wav }
    return file
  }

  function complete(entry: Entry) {
    change(entry, { state: 'COMPLETED', finishedAt: now(), artifacts: artifactsOf(entry.files!) })
  }

  async function create(
    key: string,
    parameters: Parameters,
    sound: { kit: string; mixPreset?: string; drums?: Job['drums'] },
    edit?: { parentId: string; saved: SavedEdit },
  ): Promise<Job> {
    const { modelVersion, usuls, kitNames } = await data()
    const known = idsByKey.get(key)
    if (known && entries.has(known)) return entries.get(known)!.job
    const id = crypto.randomUUID()
    idsByKey.set(key, id)
    const { tempo, ...others } = parameters
    const message = {
      jobId: id,
      payload: {
        ...others,
        bpm: quartersPerMinute(tempo),
        bars: BARS,
        modelVersion,
        kit: sound.kit,
        mixPreset: sound.mixPreset ?? null,
        drums: sound.drums?.source === 'learned' ? { style: sound.drums.style, model: sound.drums.model } : null,
        ...(edit && { parentJobId: edit.parentId, events: edit.saved.events, mix: edit.saved.mix }),
      },
    }
    const createdAt = now()
    const job: Job = {
      ...parameters,
      ...sound,
      id,
      state: 'QUEUED',
      attempt: 1,
      version: 0,
      verifiedByMusician: usuls.find((usul) => usul.id === parameters.usulId)?.verifiedByMusician ?? false,
      bars: BARS,
      modelVersion,
      parentId: edit?.parentId,
      editable: true,
      createdAt,
      updatedAt: createdAt,
      artifacts: [],
    }
    const work = async (entry: Entry) => {
      const kit = kitNames[sound.kit]
      if (!kit) throw new GeneratorError('INVALID_REQUEST', `there is no kit ${sound.kit}`)
      await generator.load()
      if (!edit) change(entry, { state: 'GENERATING' })
      const made = await generator.make(JSON.stringify(message), JSON.stringify(kit))
      change(entry, { state: 'RENDERING' })
      const file = await finish(entry, made.midi, made.file)
      await store.put({ id, createdAt, tempo, midi: made.midi, file })
      complete(entry)
    }
    return open(job, work, edit?.saved).job
  }

  /** A beat of this visit, an earlier one, or an example. An earlier one is rendered again. */
  async function find(id: string): Promise<Entry> {
    const known = entries.get(id)
    if (known) return known
    const content = await data()
    const example = content.examples.find((each) => each.id === id)
    const stored = example ? fromExample(example) : await store.get(id)
    // Two requests for the same beat can arrive here together.
    const meanwhile = entries.get(id)
    if (meanwhile) return meanwhile
    if (!stored) throw new ApiError(404, { code: 'JOB_NOT_FOUND' })
    const job: Job = { ...jobOf(stored, content.modelVersion), state: 'RENDERING', version: 2, finishedAt: undefined }
    return open(job, async (entry) => {
      await finish(entry, stored.midi, stored.file)
      complete(entry)
    })
  }

  async function filesOf(id: string): Promise<Files> {
    const entry = await find(id)
    await entry.finished
    if (!entry.files) throw new ApiError(404, { code: 'JOB_NOT_FOUND' })
    return entry.files
  }

  return {
    listUsuls: async () => (await data()).usuls,
    listKits: async () => (await data()).kits,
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
    getJob: async (id) => (await find(id)).job,
    createJob: async (request, key) => {
      const { kits, trapUsuls, drumModel } = await data()
      const kit = request.kit ?? kits.defaultKit
      const { usulId, tempo, density, variation, groove, seed = newSeed() } = request
      const usesPreset = trapUsuls.includes(usulId) && kits.kits.find((each) => each.id === kit)?.presets
      const mixPreset = usesPreset ? kits.defaultPreset.id : undefined
      const drums: Job['drums'] = !trapUsuls.includes(usulId)
        ? undefined
        : request.drums?.source === 'learned'
          ? { source: 'learned', style: request.drums.style, model: drumModel.id }
          : { source: 'trap' }
      return create(key, { usulId, tempo, density, variation, groove, seed }, { kit, mixPreset, drums })
    },
    saveEdit: async (parentId, saved, key) => {
      const { kits, trapUsuls } = await data()
      const file = parseBeatFile((await filesOf(parentId)).metadata)!
      const { usulId, tempo, density, variation, groove, seed, drums } = (await find(parentId)).job
      const kit = saved.kit ?? file.edit.kit
      const before = { kit: file.edit.kit, preset: file.preset }
      const mixPreset = presetAfterChange(before, kit, kits, trapUsuls.includes(usulId))?.id
      const parameters = { usulId, tempo, density, variation, groove, seed }
      return create(key, parameters, { kit, mixPreset, drums }, { parentId, saved })
    },
    getEdit: async (id) => {
      const entry = await find(id)
      if (entry.edit) return entry.edit
      const { events, mix, kit } = parseBeatFile((await filesOf(id)).metadata)!.edit
      return { events: [...events], mix: { ...mix, strokes: [...mix.strokes] }, kit }
    },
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
    loadFile: async (job, type) => (await filesOf(job.id))[type],
    loadKit: loadKitFiles,
  }
}

function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] % (LIMITS.seed.max + 1)
}

/** Finished beats can be rendered again, so the oldest ones give their memory back. */
function forgetOldest(entries: Map<string, Entry>) {
  const finished = [...entries.values()].filter(({ job }) => isFinal(job))
  for (const { job } of finished.slice(0, Math.max(0, entries.size - MAX_OPEN))) {
    entries.delete(job.id)
    for (const { url } of job.artifacts) URL.revokeObjectURL(url)
  }
}

function artifactsOf(files: Files): Job['artifacts'] {
  const types = { midi: 'audio/midi', wav: 'audio/wav', metadata: 'application/json' } as const
  return (Object.keys(types) as (keyof Files)[]).map((type) => ({
    type,
    contentType: types[type],
    sizeBytes: files[type].byteLength,
    url: URL.createObjectURL(new Blob([files[type]], { type: types[type] })),
  }))
}

function jobOf({ id, createdAt, tempo, file }: StoredBeat, modelVersion: string): Job {
  const content = JSON.parse(file) as Content
  const { usul, seed, density, variation, groove } = content.parameters
  return {
    id,
    state: 'COMPLETED',
    attempt: 1,
    version: 3,
    usulId: usul,
    verifiedByMusician: content.template.verified_by_musician,
    tempo,
    bars: BARS,
    density,
    variation,
    groove,
    seed,
    modelVersion: content.generator_version,
    kit: content.kit.name,
    mixPreset: content.preset?.id,
    // Before format 4 a 4/4 beat always had the trap rules.
    drums: content.drums ?? (content.timing.meter === '4/4' ? { source: 'trap' } : undefined),
    parentId: content.edit?.parent_job_id,
    editable: content.generator_version === modelVersion,
    createdAt,
    updatedAt: createdAt,
    finishedAt: createdAt,
    artifacts: [],
  }
}

function fromExample({ id, midi, file }: DemoData['examples'][number]): StoredBeat {
  const { tempo } = (JSON.parse(file) as { parameters: { tempo: Tempo } }).parameters
  const bytes = Uint8Array.from(atob(midi), (character) => character.charCodeAt(0))
  return { id, createdAt: new Date(0).toISOString(), tempo, midi: bytes, file }
}

/** beat.json names the WAV file that belongs to it. Python has written it before the audio was there. */
export function withChecksum(file: string, checksum: string): string {
  return file.replace(/("wav": \{\s*"sha256": ")[0-9a-f]{64}/, `$1${checksum}`)
}

async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const loadKitFiles: BeatApi['loadKit'] = async (sha256, signal) => {
  const [description, wav] = await Promise.all([
    loadFrom(`kits/${sha256}/kit.json`, signal).then((response) => response.json() as Promise<KitDescription>),
    loadFrom(`kits/${sha256}/kit.wav`, signal).then((response) => response.arrayBuffer()),
  ])
  return { description, wav }
}

/** The renderer of the edit view, for whole files. */
export function wavRenderer(loadKit: BeatApi['loadKit'] = loadKitFiles): Options['render'] {
  const kits = new Map<string, Promise<{ kit: Awaited<ReturnType<typeof decodeKit>>; takes: TakeBuffers }>>()

  const kitOf = (checksum: string) => {
    const known = kits.get(checksum)
    if (known) return known
    const loaded = loadKit(checksum)
      .then(({ description, wav }) => decodeKit(description, wav))
      .then((kit) => ({ kit, takes: new TakeBuffers(kit) }))
    kits.set(checksum, loaded)
    loaded.catch(() => kits.delete(checksum))
    return loaded
  }

  return async (file) => {
    const { edit, kitChecksum, preset, microsecondsPerQuarter, frames } = parseBeatFile(file)!
    const { ticks } = (JSON.parse(new TextDecoder().decode(file)) as { timing: { ticks: number } }).timing
    const { kit, takes } = await kitOf(kitChecksum)
    const timing = { ticks, frames, microsecondsPerQuarter }
    const { buffer } = await renderPreview(edit, kit, takes, timing, preset)
    return encodeWav([buffer.getChannelData(0), buffer.getChannelData(1)])
  }
}
