import type { PythonFiles } from '../python/load.ts'

/** What is asked: a method of usul_worker.editor.Editor and what it gets. */
export type Ask =
  | { method: 'open'; payload: string }
  | { method: 'gains' }
  | { method: 'part'; song: string; index: number }
  | { method: 'sound'; index: number; track: string; lane: string; pitch: number }

export type ToEditor = { type: 'start'; files: PythonFiles } | { type: 'ask'; id: number; ask: Ask }
export type FromEditor =
  | { type: 'progress'; share: number }
  | { type: 'ready' }
  | { type: 'failed'; reason: string }
  /** JSON, or interleaved stereo. */
  | { type: 'answer'; id: number; answer: string | Float32Array<ArrayBuffer> }
  | { type: 'refused'; id: number; reason: string }
