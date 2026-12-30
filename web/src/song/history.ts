import { isFinal, type Job } from '../api/beatApi.ts'

/**
 * The newest song, what is still being made, and the last song that was finished: its files stay until the next one
 * is ready, also when that one fails. The rest is history, an unsaved song has no sound any more.
 */
export function divided(jobs: readonly Job[]): { current: Job[]; earlier: Job[] } {
  const playable = jobs.findIndex((job) => job.state === 'COMPLETED' && !job.filesDeleted)
  const isCurrent = (job: Job, place: number) => place === 0 || place === playable || !isFinal(job)
  return { current: jobs.filter(isCurrent), earlier: jobs.filter((job, place) => !isCurrent(job, place)) }
}
