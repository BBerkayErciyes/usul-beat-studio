import {
  QueryClient,
  queryOptions,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { decodeKit } from '../audio/kit.ts'
import { parseBeatFile } from '../beat/beatFile.ts'
import type { Edit } from '../beat/edit.ts'
import { patternFromMidi } from '../beat/pattern.ts'
import { isFinal, type BeatApi, type BeatRequest, type Job } from './beatApi.ts'
import { useApi } from './context.ts'
import { isTemporary } from './errors.ts'

const RECENT_JOBS = 8
const JOBS = ['jobs']
const USULS = ['usuls']
const jobKey = (id: string) => ['job', id]

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // The backend can run on this computer, so the browser's online state says nothing.
      queries: { networkMode: 'always', retry: (count, error) => count < 1 && isTemporary(error) },
      mutations: { networkMode: 'always' },
    },
  })
}

/** Asks again every few seconds while the backend is away. The reason is in `failureReason` meanwhile. */
const untilItAnswers = {
  retry: (_count: number, error: unknown) => isTemporary(error),
  retryDelay: 3000,
}

/** Starts a query again at once, also when it waits for its next try. */
export function useRetry(): (key: QueryKey) => void {
  const client = useQueryClient()
  return (queryKey) => {
    void client.cancelQueries({ queryKey }).then(() => client.refetchQueries({ queryKey }))
  }
}

export function useUsuls() {
  const api = useApi()
  return useQuery({
    queryKey: USULS,
    queryFn: ({ signal }) => api.listUsuls(signal),
    staleTime: Infinity,
    ...untilItAnswers,
  })
}

export function useRecentJobs() {
  const api = useApi()
  return useQuery({
    queryKey: JOBS,
    queryFn: ({ signal }) => api.listJobs(RECENT_JOBS, signal),
    refetchInterval: ({ state }) => (state.data?.some((job) => !isFinal(job)) ? 5000 : false),
    ...untilItAnswers,
  })
}

/** The job as far as it is known. An older version never replaces a newer one. */
function newest(client: QueryClient, job: Job): Job {
  const known = client.getQueryData<Job>(jobKey(job.id))
  return known && known.version >= job.version ? known : job
}

/** Puts a job into the cache, also into the list of recent jobs. */
function store(client: QueryClient, job: Job): void {
  const current = newest(client, job)
  client.setQueryData(jobKey(job.id), current)
  client.setQueryData<readonly Job[]>(JOBS, (jobs) =>
    jobs?.map((each) => (each.id === current.id ? current : each)),
  )
}

/** A job that stays current until it is final. Without an id nothing is asked. */
export function useJob(id: string | null) {
  const api = useApi()
  const client = useQueryClient()
  const [connected, setConnected] = useState(true)
  const query = useQuery({
    queryKey: jobKey(id ?? ''),
    queryFn: id === null ? skipToken : async ({ signal }) => newest(client, await api.getJob(id, signal)),
    staleTime: Infinity,
    ...untilItAnswers,
  })
  const isOpen = query.data !== undefined && !isFinal(query.data)

  useEffect(() => {
    if (!isOpen || id === null) return
    const stop = api.followJob(id, {
      onJob: (job) => {
        store(client, job)
        if (isFinal(job)) void client.invalidateQueries({ queryKey: JOBS })
      },
      onConnection: setConnected,
      // Asking once more puts the reason into the query.
      onError: () => void client.invalidateQueries({ queryKey: jobKey(id) }),
    })
    return () => {
      stop()
      setConnected(true)
    }
  }, [api, client, id, isOpen])

  return { ...query, connected }
}

/** A request that makes a new job, which is then put into the cache. */
function useNewJob<T>(send: (api: BeatApi, variables: T) => Promise<Job>, onCreated: (id: string) => void) {
  const api = useApi()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (variables: T) => send(api, variables),
    onSuccess: (job) => {
      store(client, job)
      void client.invalidateQueries({ queryKey: JOBS })
      onCreated(job.id)
    },
  })
}

export function useCreateBeat(onCreated: (id: string) => void) {
  return useNewJob(
    (api, { request, key }: { request: BeatRequest; key: string }) => api.createJob(request, key),
    onCreated,
  )
}

export function useSaveEdit(onSaved: (id: string) => void) {
  return useNewJob(
    (api, { parentId, edit, key }: { parentId: string; edit: Edit; key: string }) =>
      api.saveEdit(
        parentId,
        { events: [...edit.events], mix: { ...edit.mix, strokes: [...edit.mix.strokes] }, kit: edit.kit },
        key,
      ),
    onSaved,
  )
}

/** Renders an edit again that was saved but failed. */
export function useSaveAgain(onSaved: (id: string) => void) {
  return useNewJob(
    async (api, { job, key }: { job: Job; key: string }) =>
      api.saveEdit(job.parentId!, await api.getEdit(job.id), key),
    onSaved,
  )
}

/** The events of a beat, or null if it was made before they were stored. */
export function useBeatFile(job: Job) {
  const api = useApi()
  return useQuery({
    queryKey: ['file', job.id],
    queryFn: async ({ signal }) => parseBeatFile(await api.loadFile(job, 'metadata', signal)),
    staleTime: Infinity,
  })
}

/** Without it the page still works: new beats get the default of the server. */
export function useKits() {
  const api = useApi()
  return useQuery({
    queryKey: ['kits'],
    queryFn: ({ signal }) => api.listKits(signal),
    // The checksums come from the worker. Right after the first start they can be missing.
    staleTime: ({ state }) => (state.data?.kits.every(({ sha256 }) => sha256) ? Infinity : 0),
    refetchInterval: ({ state }) => (state.data?.kits.every(({ sha256 }) => sha256) ? false : 5000),
    ...untilItAnswers,
  })
}

const kitQuery = (api: BeatApi, sha256: string) =>
  queryOptions({
    queryKey: ['kit', sha256],
    queryFn: async ({ signal }) => {
      const { description, wav } = await api.loadKit(sha256, signal)
      return decodeKit(description, wav)
    },
    staleTime: Infinity,
  })

/** The sounds of a kit. Once they are there, those of `next` are loaded too, so that a change is heard at once. */
export function useKit(sha256: string | undefined, next: readonly string[]) {
  const api = useApi()
  const client = useQueryClient()
  const query = useQuery(
    sha256 === undefined ? { queryKey: ['kit', ''], queryFn: skipToken } : kitQuery(api, sha256),
  )
  const isReady = query.data !== undefined
  const others = next.join(' ')
  useEffect(() => {
    if (!isReady || !others) return
    for (const each of others.split(' ')) void client.prefetchQuery(kitQuery(api, each))
  }, [api, client, isReady, others])
  return query
}

/** The files of a completed job never change. */
export function usePattern(job: Job, grouping: readonly number[]) {
  const api = useApi()
  return useQuery({
    queryKey: ['pattern', job.id, grouping],
    queryFn: async ({ signal }) => patternFromMidi(await api.loadFile(job, 'midi', signal), grouping),
    staleTime: Infinity,
  })
}

export function useSound(job: Job) {
  const api = useApi()
  return useQuery({
    queryKey: ['sound', job.id],
    queryFn: ({ signal }) => api.loadFile(job, 'wav', signal),
    staleTime: Infinity,
    // Some megabytes each.
    gcTime: 60_000,
  })
}
