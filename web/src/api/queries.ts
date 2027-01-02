import {
  QueryClient,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { Song } from '../editor/song.ts'
import { parseSongFile } from '../song/songFile.ts'
import { typedWords, withWords } from '../lyrics/words.ts'
import { fileUrl, isFinal, type Job, type Ratings, type SongEditing, type SongLibrary, type SongRequest } from './beatApi.ts'
import { useApi } from './context.ts'
import { isTemporary } from './errors.ts'

const RECENT_JOBS = 12
const JOBS = ['jobs']
const STYLES = ['styles']
const SAVED = ['saved']
const RATINGS = ['ratings']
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
    // A completed job has no event stream any more.
    refetchInterval: ({ state }) => (state.data?.stems === 'MAKING' ? 2000 : false),
    ...untilItAnswers,
  })
  const isOpen = query.data !== undefined && !isFinal(query.data)

  useEffect(() => {
    if (!isOpen || id === null) return
    const stop = api.followJob(id, {
      onJob: (job) => {
        store(client, job)
        if (!isFinal(job)) return
        void client.invalidateQueries({ queryKey: JOBS })
        // The files of the song before are gone now, unless it was saved.
        void client.invalidateQueries({ queryKey: ['job'], predicate: ({ queryKey }) => queryKey[1] !== id })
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

/** Makes a song from edited notes. */
export function useMakeEdit(editor: SongEditing, onCreated: (id: string) => void) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, song, key }: { id: string; song: Song | (() => Promise<Song>); key: string }) =>
      Promise.resolve(typeof song === 'function' ? song() : song).then((notes) => editor.makeEdit(id, notes, key)),
    onSuccess: (job) => {
      store(client, job)
      void client.invalidateQueries({ queryKey: JOBS })
      onCreated(job.id)
    },
  })
}

/** Asks for the stems. The job says when they are there. */
export function useMakeStems(makeStems: (id: string) => Promise<Job>) {
  const client = useQueryClient()
  return useMutation({ mutationFn: makeStems, onSuccess: (job) => store(client, job) })
}

export function useSavedSongs(library: SongLibrary | undefined) {
  return useQuery({
    queryKey: SAVED,
    queryFn: library ? ({ signal }) => library.list(signal) : skipToken,
    staleTime: Infinity,
    ...untilItAnswers,
  })
}

/** Saves a song, if it is not saved yet, and what was typed for it. Words belong to a saved song. */
export function useSaveSong(library: SongLibrary | undefined) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (job: Job) => {
      if (!library) throw new Error('Songs cannot be saved here')
      const find = async () => (await library.list()).find(({ jobId }) => jobId === job.id)
      const typed = typedWords.unsaved(job.id)
      let song = await find()
      if (!song) {
        await library.save(job)
        song = typed && (await find())
      }
      if (song && typed) await library.saveLyrics(song.id, withWords(typed.words))
      return typed
    },
    onSuccess: async (typed, job) => {
      // The list has the words before they are let go, or the page would be empty for a moment.
      await client.invalidateQueries({ queryKey: SAVED })
      const now = typedWords.get(job.id)
      if (!typed || !now) return
      // What was typed meanwhile is not saved.
      if (now === typed) typedWords.forget(job.id)
      else typedWords.set(job.id, now.words, typed.words)
    },
    // A part of it can have been done.
    onError: () => void client.invalidateQueries({ queryKey: SAVED }),
  })
}

/** Waits for the new list, but not to report a failure: the server that failed may not answer for a long time. */
function askedAgain(client: QueryClient, queryKey: QueryKey, error: unknown): Promise<void> | undefined {
  const asked = client.invalidateQueries({ queryKey })
  return error ? undefined : asked
}

export function useDeleteSaved(library: SongLibrary) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => library.delete(id),
    // Also after a failure: the song can be gone already.
    onSettled: (_, error) => askedAgain(client, SAVED, error),
  })
}

export function useRatings(ratings: Ratings) {
  return useQuery({
    queryKey: RATINGS,
    queryFn: ({ signal }) => ratings.list(signal),
    staleTime: Infinity,
    ...untilItAnswers,
  })
}

export function useRate(ratings: Ratings) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, liked }: { id: string; liked: boolean | null }) => ratings.rate(id, liked),
    // The buttons show what is stored, also after a failure.
    onSettled: (_, error) => askedAgain(client, RATINGS, error),
  })
}

/** What beat.json says about a completed song. Null for an older beat. It comes after the loop. */
export function useSongInfo(job: Job) {
  const api = useApi()
  const hasInfo = job.artifacts.some(({ type }) => type === 'metadata')
  return useQuery({
    queryKey: ['info', job.id],
    queryFn: hasInfo ? async ({ signal }) => parseSongFile(await api.loadFile(job, 'metadata', signal)) : skipToken,
    staleTime: Infinity,
  })
}

/** The files of a job never change. Nothing is asked before the file is there. */
export function useSound(job: Job, type: 'wav' | 'loop', isNeeded = true) {
  const api = useApi()
  return useQuery({
    queryKey: ['sound', job.id, type],
    queryFn: !isNeeded || fileUrl(job, type) === undefined ? skipToken : ({ signal }) => api.loadFile(job, type, signal),
    staleTime: Infinity,
    // A song has some tens of megabytes.
    gcTime: 60_000,
  })
}
