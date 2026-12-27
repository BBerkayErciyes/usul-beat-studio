import type { components } from './schema.ts'

type Schemas = components['schemas']
export type Usul = Schemas['Usul']
export type Job = Schemas['JobView']
export type JobState = Job['state']
export type BeatRequest = Schemas['CreateJobRequest']
export type Tempo = Schemas['Tempo']
export type TempoUnit = Tempo['unit']
export type FileType = 'midi' | 'wav'

export type JobListener = {
  onJob: (job: Job) => void
  onConnection: (connected: boolean) => void
  /** The job cannot be followed any longer. Nothing is called after this. */
  onError: (error: unknown) => void
}

/** Everything the page needs from the outside. A static demo can implement it with prerendered files. */
export interface BeatApi {
  listUsuls(signal?: AbortSignal): Promise<readonly Usul[]>
  /** Newest first. */
  listJobs(size: number, signal?: AbortSignal): Promise<readonly Job[]>
  getJob(id: string, signal?: AbortSignal): Promise<Job>
  /** The same key never creates a second job. */
  createJob(request: BeatRequest, idempotencyKey: string): Promise<Job>
  /** Reports every newer version of the job until it is final. Returns the function that stops it. */
  followJob(id: string, listener: JobListener): () => void
  loadFile(job: Job, type: FileType, signal?: AbortSignal): Promise<ArrayBuffer>
}

export function isFinal(job: Job): boolean {
  return job.state === 'COMPLETED' || job.state === 'FAILED'
}

/** Address of a file for a download link. Only a completed job has files. */
export function fileUrl(job: Job, type: FileType): string | undefined {
  return job.artifacts.find((artifact) => artifact.type === type)?.url
}
