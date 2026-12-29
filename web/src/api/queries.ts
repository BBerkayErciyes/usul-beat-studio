import {
  QueryClient,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { parseSongFile } from '../song/songFile.ts'
import { isFinal, type Job, type SongRequest } from './beatApi.ts'
import { useApi } from './context.ts'
import { isTemporary } from './errors.ts'

const RECENT_JOBS = 8
const JOBS = ['jobs']
const STYLES = ['styles']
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

export function useStyles() {
  const api = useApi()
  return useQuery({
    queryKey: STYLES,
    queryFn: ({ signal }) => api.listStyles(signal),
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

export function useCreateSong(onCreated: (id: string) => void) {
  const api = useApi()
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ request, key }: { request: SongRequest; key: string }) => api.createJob(request, key),
    onSuccess: (job) => {
      store(client, job)
      void client.invalidateQueries({ queryKey: JOBS })
      onCreated(job.id)
    },
  })
}

/** What beat.json says about a completed song. Null for an older beat. */
export function useSongInfo(job: Job) {
  const api = useApi()
  return useQuery({
    queryKey: ['info', job.id],
    queryFn: async ({ signal }) => parseSongFile(await api.loadFile(job, 'metadata', signal)),
    staleTime: Infinity,
  })
}

/** The files of a completed job never change. */
export function useSound(job: Job, type: 'wav' | 'loop') {
  const api = useApi()
  return useQuery({
    queryKey: ['sound', job.id, type],
    queryFn: ({ signal }) => api.loadFile(job, type, signal),
    staleTime: Infinity,
    // A song has some tens of megabytes.
    gcTime: 60_000,
  })
}
