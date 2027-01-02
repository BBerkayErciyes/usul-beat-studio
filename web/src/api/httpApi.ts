import createClient from 'openapi-fetch'
import { fileUrl, type BeatApi } from './beatApi.ts'
import { toError, UnreachableError } from './errors.ts'
import { followJob } from './followJob.ts'
import { engineFiles, type EngineData } from '../python/files.ts'
import type { Song } from '../editor/song.ts'
import type { paths } from './schema.ts'

type Answer<T> = { data?: T; error?: unknown; response: Response }

async function connect<T>(request: Promise<T>): Promise<T> {
  try {
    return await request
  } catch (error) {
    // fetch reports a failed connection as TypeError. An aborted request stays what it is.
    throw error instanceof TypeError ? new UnreachableError(error.message) : error
  }
}

async function read<T>(request: Promise<Answer<T>>): Promise<T> {
  const { data, error, response } = await connect(request)
  if (!response.ok || data === undefined) throw toError(response.status, error)
  return data
}

/** For answers without a body. */
async function done(request: Promise<Answer<unknown>>): Promise<void> {
  const { error, response } = await connect(request)
  if (!response.ok) throw toError(response.status, error)
}

async function load(url: string, signal?: AbortSignal): Promise<Response> {
  const response = await connect(fetch(url, { signal }))
  if (!response.ok) throw toError(response.status, await response.json().catch(() => undefined))
  return response
}

/** The backend on the same origin. */
export function httpApi(): BeatApi {
  const client = createClient<paths>({ baseUrl: window.location.origin })

  const getJob: BeatApi['getJob'] = (id, signal) =>
    read(client.GET('/api/v1/jobs/{id}', { params: { path: { id } }, signal }))

  return {
    getJob,
    listStyles: (signal) => read(client.GET('/api/v1/styles', { signal })),
    listJobs: async (size, signal) =>
      (await read(client.GET('/api/v1/jobs', { params: { query: { size } }, signal }))).items,
    createJob: (request, idempotencyKey) =>
      read(
        client.POST('/api/v1/jobs', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body: request,
        }),
      ),
    followJob: (id, listener) =>
      followJob(
        {
          getJob: (signal) => getJob(id, signal),
          openStream: () => new EventSource(`/api/v1/jobs/${encodeURIComponent(id)}/events`),
        },
        listener,
      ),
    loadFile: async (job, type, signal) => {
      const url = fileUrl(job, type)
      if (!url) throw new Error(`Job ${job.id} has no ${type} file`)
      return connect((await load(url, signal)).arrayBuffer())
    },
    makeStems: (id) => read(client.POST('/api/v1/jobs/{id}/stems', { params: { path: { id } } })),
    editor: {
      engine: async () => {
        const base = new URL('/engine/', window.location.origin)
        const response = await load(new URL('engine.json', base).href)
        return engineFiles((await response.json()) as EngineData, base.href)
      },
      loadNotes: async (id) =>
        (await read(client.GET('/api/v1/jobs/{id}/song', { params: { path: { id } } }))) as unknown as Song,
      makeEdit: (id, song, idempotencyKey) =>
        read(
          client.POST('/api/v1/jobs/{id}/edits', {
            params: { path: { id }, header: { 'Idempotency-Key': idempotencyKey } },
            body: { song: song as unknown as Record<string, never> },
          }),
        ),
    },
    ratings: {
      list: (signal) => read(client.GET('/api/v1/ratings', { signal })),
      rate: (id, liked) => {
        const params = { path: { id } }
        return done(
          liked === null
            ? client.DELETE('/api/v1/jobs/{id}/rating', { params })
            : client.PUT('/api/v1/jobs/{id}/rating', { params, body: { liked } }),
        )
      },
      exportUrl: () => '/api/v1/ratings/export',
    },
    library: {
      list: (signal) => read(client.GET('/api/v1/saved-songs', { signal })),
      save: ({ id }) => done(client.POST('/api/v1/jobs/{id}/save', { params: { path: { id } } })),
      saveLyrics: (id, lyrics) =>
        done(client.PUT('/api/v1/saved-songs/{id}/lyrics', { params: { path: { id } }, body: lyrics })),
      delete: (id) => done(client.DELETE('/api/v1/saved-songs/{id}', { params: { path: { id } } })),
      loadSong: async (song) => {
        const file = song.files.find(({ type }) => type === 'wav')
        if (!file) throw new Error(`Saved song ${song.id} has no sound`)
        return connect((await load(file.url)).arrayBuffer())
      },
    },
  }
}
