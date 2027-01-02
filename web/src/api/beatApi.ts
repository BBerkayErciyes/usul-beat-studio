import type { Song } from '../editor/song.ts'
import type { PythonFiles } from '../python/load.ts'
import type { components } from './schema.ts'

type Schemas = components['schemas']
export type Style = Schemas['Style']
export type Job = Schemas['JobView']
export type JobState = Job['state']
export type SongRequest = Schemas['CreateJobRequest']
export type Length = NonNullable<SongRequest['length']>
export type SavedSong = Schemas['SavedSongView']
/** The words of a saved song, one line for each bar. */
export type Lyrics = Schemas['Lyrics']
export type Rating = Schemas['Rating']
export type FileType = Schemas['ArtifactView']['type']

export type JobListener = {
  onJob: (job: Job) => void
  onConnection: (connected: boolean) => void
  /** The job cannot be followed any longer. Nothing is called after this. */
  onError: (error: unknown) => void
}

/** Everything the page needs from the outside. The backend is one source, see httpApi.ts, and the static demo is another, see demo/demoApi.ts. */
export interface BeatApi {
  listStyles(signal?: AbortSignal): Promise<readonly Style[]>
  /** Newest first. */
  listJobs(size: number, signal?: AbortSignal): Promise<readonly Job[]>
  getJob(id: string, signal?: AbortSignal): Promise<Job>
  /** The same key never creates a second job. */
  createJob(request: SongRequest, idempotencyKey: string): Promise<Job>
  /** Reports every newer version of the job until it is final. Returns the function that stops it. */
  followJob(id: string, listener: JobListener): () => void
  loadFile(job: Job, type: FileType, signal?: AbortSignal): Promise<ArrayBuffer>
  /** Asks for the stems of a completed song. Missing where they cannot be made. */
  makeStems?(id: string): Promise<Job>
  /** Missing where songs cannot be saved. */
  library?: SongLibrary
  /** Missing where notes cannot be edited. */
  editor?: SongEditing
  /** Missing where nothing is collected. */
  ratings?: Ratings
}

export interface SongEditing {
  /** Where the engine for the preview is, and the version that it has. */
  engine(): Promise<PythonFiles & { modelVersion: string }>
  /** The notes of an edited song. */
  loadNotes(id: string): Promise<Song>
  /** Makes a new song from the notes of a completed one. The same key never creates a second job. */
  makeEdit(id: string, song: Song, idempotencyKey: string): Promise<Job>
}

/** What a listener thinks of the songs. */
export interface Ratings {
  list(signal?: AbortSignal): Promise<readonly Rating[]>
  /** null takes it back. */
  rate(jobId: string, liked: boolean | null): Promise<void>
  /** Address of a file with all of them. */
  exportUrl(ratings: readonly Rating[]): string
}

/** Songs that are kept until somebody deletes them. */
export interface SongLibrary {
  /** Newest first. */
  list(signal?: AbortSignal): Promise<readonly SavedSong[]>
  save(job: Job): Promise<void>
  /** They replace the earlier ones. Without any part they are deleted. */
  saveLyrics(id: string, lyrics: Lyrics): Promise<void>
  delete(id: string): Promise<void>
  /** The sound of the whole song. */
  loadSong(song: SavedSong): Promise<ArrayBuffer>
}

export function isFinal(job: Job): boolean {
  return job.state === 'COMPLETED' || job.state === 'FAILED'
}

/** Address of a file for a download link. The loop of a song comes first, the rest when it is completed. */
export function fileUrl(job: Job, type: FileType): string | undefined {
  return job.artifacts.find((artifact) => artifact.type === type)?.url
}

const FILES: Record<FileType, string> = {
  midi: '.mid',
  wav: '.wav',
  loop: '-loop.wav',
  stems: '-stems.zip',
  metadata: '.json',
}

/** The name of a downloaded file, the same that the backend gives it. */
export function fileName(
  job: Pick<Job, 'usulId' | 'styleId' | 'bpm' | 'key' | 'seed' | 'length'> | SavedSong,
  type: FileType,
): string {
  // A beat of the earlier usul studio.
  if ('usulId' in job && job.usulId) return `${job.usulId}-${job.bpm}-quarter-seed${job.seed}${FILES[type]}`
  const key = job.key?.replace('#', 'sharp')
  return `${job.styleId}-${job.bpm}bpm-${key}-seed${job.seed}-${job.length}${FILES[type]}`
}
