import type { KitDescription } from '../audio/kit.ts'
import type { components } from './schema.ts'

type Schemas = components['schemas']
export type Usul = Schemas['Usul']
export type Job = Schemas['JobView']
export type JobState = Job['state']
export type BeatRequest = Schemas['CreateJobRequest']
export type Tempo = Schemas['Tempo']
export type TempoUnit = Tempo['unit']
export type DrumSource = Schemas['DrumSource']
export type SavedEdit = Schemas['BeatEdit']
export type KitList = Schemas['KitList']
export type FileType = 'midi' | 'wav' | 'metadata'

export type JobListener = {
  onJob: (job: Job) => void
  onConnection: (connected: boolean) => void
  /** The job cannot be followed any longer. Nothing is called after this. */
  onError: (error: unknown) => void
}

/** Everything the page needs from the outside. The backend is one source, see httpApi.ts, and the static demo is another, see demo/demoApi.ts. */
export interface BeatApi {
  listUsuls(signal?: AbortSignal): Promise<readonly Usul[]>
  /** Newest first. */
  listJobs(size: number, signal?: AbortSignal): Promise<readonly Job[]>
  getJob(id: string, signal?: AbortSignal): Promise<Job>
  /** The same key never creates a second job. */
  createJob(request: BeatRequest, idempotencyKey: string): Promise<Job>
  /** Saves an edited version of a completed beat as a new beat. The same key never creates a second one. */
  saveEdit(parentId: string, edit: SavedEdit, idempotencyKey: string): Promise<Job>
  /** What was saved for an edited beat. */
  getEdit(id: string, signal?: AbortSignal): Promise<SavedEdit>
  /** Reports every newer version of the job until it is final. Returns the function that stops it. */
  followJob(id: string, listener: JobListener): () => void
  loadFile(job: Job, type: FileType, signal?: AbortSignal): Promise<ArrayBuffer>
  /** The kits that can be chosen, and the mix preset for beats with trap drums. */
  listKits(signal?: AbortSignal): Promise<KitList>
  /** The sounds of the worker with this checksum. */
  loadKit(sha256: string, signal?: AbortSignal): Promise<{ description: KitDescription; wav: ArrayBuffer }>
}

export function isFinal(job: Job): boolean {
  return job.state === 'COMPLETED' || job.state === 'FAILED'
}

/** Address of a file for a download link. Only a completed job has files. */
export function fileUrl(job: Job, type: FileType): string | undefined {
  return job.artifacts.find((artifact) => artifact.type === type)?.url
}

const EXTENSIONS: Record<FileType, string> = { midi: 'mid', wav: 'wav', metadata: 'json' }

/** The name of a downloaded file, the same that the backend and the command line give it. */
export function fileName({ id, usulId, tempo, seed, parentId }: Job, type: FileType): string {
  // The seed names a generated beat, but many edits can start from it.
  const edit = parentId ? `-edit-${id.slice(0, 8)}` : ''
  return `${usulId}-${tempo.bpm}-${tempo.unit}-seed${seed}${edit}.${EXTENSIONS[type]}`
}
