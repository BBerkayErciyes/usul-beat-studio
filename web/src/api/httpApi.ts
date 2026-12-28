import createClient from 'openapi-fetch'
import type { KitDescription } from '../audio/kit.ts'
import { fileUrl, type BeatApi } from './beatApi.ts'
import { toError, UnreachableError } from './errors.ts'
import { followJob } from './followJob.ts'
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
    listUsuls: (signal) => read(client.GET('/api/v1/usuls', { signal })),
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
    saveEdit: (id, { events, mix, kit }, idempotencyKey) =>
      read(
        client.POST('/api/v1/jobs/{id}/edits', {
          params: { path: { id }, header: { 'Idempotency-Key': idempotencyKey } },
          body: { events, mix, kit },
        }),
      ),
    getEdit: (id, signal) => read(client.GET('/api/v1/jobs/{id}/edit', { params: { path: { id } }, signal })),
    listKits: (signal) => read(client.GET('/api/v1/kits', { signal })),
    loadKit: async (sha256, signal) => {
      const address = `/api/v1/kits/${encodeURIComponent(sha256)}/kit`
      const [description, wav] = await Promise.all([
        load(`${address}.json`, signal).then((response) => connect(response.json() as Promise<KitDescription>)),
        load(`${address}.wav`, signal).then((response) => connect(response.arrayBuffer())),
      ])
      return { description, wav }
    },
  }
}
