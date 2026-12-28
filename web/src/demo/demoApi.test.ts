import { beforeEach, expect, test, vi } from 'vitest'
import type { BeatApi, Job } from '../api/beatApi.ts'
import { KITS, MAQSUM, ROMAN } from '../test/fixtures.ts'
import { memoryStore, type BeatStore } from './beatStore.ts'
import { demoApi, withChecksum } from './demoApi.ts'
import type { DemoData } from './demoData.ts'
import { GeneratorError, type MadeBeat } from './generator.ts'

const EMPTY = '0'.repeat(64)
const EXAMPLE = '00000000-0000-4000-8000-000000000001'
const SETTINGS = { tempo: { bpm: 220, unit: 'eighth' }, density: 0.5, variation: 0.4, groove: 0.5 } as const

/** beat.json as Python writes it for a request, with one stroke. */
function beatFile({ payload }: { payload: Record<string, unknown> }, kit: object): string {
  const meter = payload.usulId === MAQSUM.id ? '4/4' : '9/8'
  const drums = payload.drums as object | null | undefined
  const content = {
    format_version: 4,
    generator_version: 'rule-v1',
    edit: payload.parentJobId ? { parent_job_id: payload.parentJobId } : null,
    parameters: {
      usul: payload.usulId,
      tempo: { bpm: payload.bpm, unit: 'quarter' },
      seed: payload.seed,
      density: payload.density,
      variation: payload.variation,
      groove: payload.groove,
    },
    template: { verified_by_musician: false },
    kit,
    preset: payload.mixPreset ? { id: payload.mixPreset, darbuka_semitones: 0, strokes: [] } : null,
    drums: drums ? { source: 'learned', ...drums } : meter === '4/4' ? { source: 'trap' } : null,
    timing: { meter, microseconds_per_quarter_note: 545_455, ticks: 17_280 },
    events: [{ grid_tick: 0, offset: 0, stroke: 'dum', role: 'anchor', velocity: 110 }],
    mix: { darbuka_semitones: 0, strokes: [] },
    midi: { sha256: 'f'.repeat(64) },
    wav: { sha256: EMPTY, frames: 10 },
  }
  return `${JSON.stringify(content, null, 2)}\n`
}

const kitNames = Object.fromEntries(KITS.kits.map(({ id }) => [id, { name: id, version: '1', sha256: 'a'.repeat(64) }]))
const data: DemoData = {
  modelVersion: 'rule-v1',
  usuls: [MAQSUM, ROMAN],
  trapUsuls: [MAQSUM.id],
  drumModel: { id: 'gmd-gru-v1', styles: ['rock', 'funk', 'hiphop'] },
  kits: KITS as DemoData['kits'],
  kitNames,
  examples: [
    {
      id: EXAMPLE,
      midi: btoa('MThd'),
      file: beatFile({ payload: { usulId: ROMAN.id, bpm: 110, seed: 42 } }, kitNames['darbuka-deep']!),
    },
  ],
  python: { path: 'pyodide/', bytes: 1 },
  core: 'core.zip',
}

const make = vi.fn<(message: string, kit: string) => Promise<MadeBeat>>()
const render = vi.fn<(file: ArrayBuffer) => Promise<ArrayBuffer>>()
let store: BeatStore

const visit = (): BeatApi =>
  demoApi({ data: async () => data, generator: { load: async () => {}, make }, store, render })

function finished(api: BeatApi, id: string): Promise<{ job: Job; states: string[] }> {
  const states: string[] = []
  return new Promise((resolve, reject) => {
    api.followJob(id, {
      onConnection: () => {},
      onError: reject,
      onJob: (job) => {
        states.push(job.state)
        if (job.finishedAt) resolve({ job, states })
      },
    })
  })
}

beforeEach(() => {
  store = memoryStore()
  make.mockReset().mockImplementation(async (message, kit) => ({
    midi: new TextEncoder().encode('MThd'),
    file: beatFile(JSON.parse(message), JSON.parse(kit)),
  }))
  render.mockReset().mockImplementation(async () => new Uint8Array([1, 2, 3]).buffer)
  let count = 0
  URL.createObjectURL = () => `blob:${++count}`
  URL.revokeObjectURL = () => {}
})

test('a new beat goes through the same states as in the full system', async () => {
  const api = visit()
  const { id, state } = await api.createJob({ usulId: MAQSUM.id, ...SETTINGS }, 'key')
  expect(state).toBe('QUEUED')
  const { job, states } = await finished(api, id)
  expect(states.at(-1)).toBe('COMPLETED')
  expect(job).toMatchObject({ kit: 'darbuka-deep', mixPreset: 'trap-1', tempo: SETTINGS.tempo, editable: true })
  expect(job.artifacts.map(({ type }) => type)).toEqual(['midi', 'wav', 'metadata'])
  // 220 eighth notes are 110 quarter notes, the unit of the contract.
  expect(JSON.parse(make.mock.calls[0][0])).toMatchObject({ jobId: id, payload: { bpm: 110, seed: job.seed } })
})

test('beat.json names the WAV file that was rendered', async () => {
  const api = visit()
  const { id } = await api.createJob({ usulId: ROMAN.id, ...SETTINGS }, 'key')
  const { job } = await finished(api, id)
  const text = new TextDecoder().decode(await api.loadFile(job, 'metadata'))
  expect(text).not.toContain(EMPTY)
  expect(JSON.parse(text).wav.sha256).toBe('039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81')
  expect(JSON.parse(text).midi.sha256).toBe('f'.repeat(64))
  expect(withChecksum(text, EMPTY)).toContain(EMPTY)
  expect(job.mixPreset).toBeUndefined()
})

test('the same key makes one beat', async () => {
  const api = visit()
  const request = { usulId: ROMAN.id, ...SETTINGS }
  const [one, two] = [await api.createJob(request, 'key'), await api.createJob(request, 'key')]
  expect(two.id).toBe(one.id)
  await finished(api, one.id)
  expect(make).toHaveBeenCalledTimes(1)
  expect((await api.createJob(request, 'other')).id).not.toBe(one.id)
})

test('beats are there at the next visit, and their sound is rendered again', async () => {
  const before = visit()
  const { id } = await before.createJob({ usulId: ROMAN.id, ...SETTINGS, seed: 5 }, 'key')
  await finished(before, id)

  const api = visit()
  expect(await api.listJobs(8)).toMatchObject([{ id, state: 'COMPLETED', seed: 5, tempo: SETTINGS.tempo }])
  expect((await api.getJob(id)).state).toBe('RENDERING')
  expect((await finished(api, id)).job.artifacts).toHaveLength(3)
  expect(make).toHaveBeenCalledTimes(1)
  expect(render).toHaveBeenCalledTimes(2)
})

test('an example needs no generator and is not one of the own beats', async () => {
  const api = visit()
  const job = await api.getJob(EXAMPLE)
  expect(job).toMatchObject({ seed: 42, usulId: ROMAN.id })
  await api.loadFile(job, 'wav')
  expect(make).not.toHaveBeenCalled()
  expect(await api.listJobs(8)).toEqual([])
})

test('an edit keeps the settings, and the kit decides about the preset', async () => {
  const api = visit()
  const parent = await api.createJob({ usulId: MAQSUM.id, ...SETTINGS, seed: 3 }, 'key')
  const edit = { events: [], mix: { darbukaSemitones: 0, strokes: [] } }
  const same = await api.saveEdit(parent.id, edit, 'a')
  const other = await api.saveEdit(parent.id, { ...edit, kit: 'synth-metal' }, 'b')
  expect(same).toMatchObject({ parentId: parent.id, seed: 3, kit: 'darbuka-deep', mixPreset: 'trap-1' })
  expect(other).toMatchObject({ kit: 'synth-metal' })
  expect(other.mixPreset).toBeUndefined()
  await finished(api, same.id)
  expect(JSON.parse(make.mock.calls[1][0]).payload).toMatchObject({ parentJobId: parent.id, events: [] })
})

test('a failure becomes a failed job, which is listed but not stored', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  make.mockRejectedValue(new GeneratorError('GENERATION_FAILED', 'broken'))
  const api = visit()
  const { id } = await api.createJob({ usulId: ROMAN.id, ...SETTINGS }, 'key')
  const { job } = await finished(api, id)
  expect(job).toMatchObject({ state: 'FAILED', error: { code: 'GENERATION_FAILED' } })
  expect(await api.listJobs(8)).toMatchObject([{ id, state: 'FAILED' }])
  expect(await store.newest(8)).toEqual([])
  await expect(api.getJob('5f0c1c4e-0000-4000-8000-000000000009')).rejects.toMatchObject({ code: 'JOB_NOT_FOUND' })
})

test('learned drums reach the generator with their model, and stay with edits and reloads', async () => {
  const api = visit()
  const make_ = async (drums?: { source: 'learned'; style: string }) => {
    const request = { ...SETTINGS, usulId: MAQSUM.id, tempo: { bpm: 95, unit: 'quarter' } as const, drums }
    const { id } = await api.createJob(request, drums?.style ?? 'trap')
    return (await finished(api, id)).job
  }
  const sent = () => JSON.parse(make.mock.calls.at(-1)![0]).payload.drums
  const drums = { source: 'learned', style: 'funk', model: 'gmd-gru-v1' }

  const created = await make_({ source: 'learned', style: 'funk' })
  expect(sent()).toEqual({ style: 'funk', model: 'gmd-gru-v1' })
  expect(created.drums).toEqual(drums)

  const edit = {
    events: [{ gridTick: 0, offset: 0, stroke: 'kick' as const, role: 'user' as const, velocity: 90 }],
    mix: { darbukaSemitones: 0, strokes: [] },
  }
  const { id } = await api.saveEdit(created.id, edit, 'edit')
  expect((await finished(api, id)).job.drums).toEqual(drums)
  expect(sent()).toEqual({ style: 'funk', model: 'gmd-gru-v1' })
  expect((await visit().getJob(created.id)).drums).toEqual(drums)

  expect((await make_()).drums).toEqual({ source: 'trap' })
  expect(sent()).toBeNull()
})
