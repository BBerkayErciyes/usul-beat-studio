import { ApiError, UnreachableError } from '../api/errors.ts'
import type { Job } from '../api/beatApi.ts'
import { BeatFileError } from '../beat/beatFile.ts'
import { DecodeError } from '../audio/loopPlayer.ts'
import { MidiError } from '../beat/midi.ts'
import type { Texts } from './en.ts'

export type Message = { title: string; text: string; code?: string }

/** What a person reads when a request or a file fails. */
export function messageOf(error: unknown, t: Texts): Message {
  if (error instanceof UnreachableError) return t.unreachable
  if (error instanceof DecodeError) return t.decodeFailed
  if (error instanceof MidiError) return t.strokesUnreadable
  if (error instanceof BeatFileError) return t.fileUnreadable
  if (error instanceof ApiError) {
    return { ...(t.problems[error.code] ?? t.unknownProblem), code: error.code }
  }
  return t.unknownProblem
}

/** These come from outside the beat, so the same beat can work the next time. The others need a new seed. */
const SAME_BEAT_CAN_WORK = new Set([
  'STORAGE_FAILED',
  'TIMED_OUT',
  'INTERNAL_ERROR',
  'INVALID_REQUEST',
  'UNKNOWN_USUL',
  'MESSAGE_REJECTED',
])

/** What a person reads about a failed job, and whether the next try should use the same seed. */
export function failureOf(job: Job, t: Texts): Message & { sameSeed: boolean } {
  const code = job.error?.code ?? 'INTERNAL_ERROR'
  const text = t.failures[code] ?? t.failures.INTERNAL_ERROR
  // An edit is stored on the server, and a new seed would not help it.
  if (job.parentId) return { title: text.title, text: t.editFailed, code, sameSeed: true }
  return { ...text, code, sameSeed: SAME_BEAT_CAN_WORK.has(code) || !(code in t.failures) }
}
