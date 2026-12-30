import type { PythonFiles } from '../../python/load.ts'
import type { Song } from '../song.ts'
import type { Ducking } from './notes.ts'

export type Biquad = readonly [readonly number[], readonly number[]]
export type Samples = Float32Array<ArrayBuffer>
export type Levels = { drive: number; trim: number }

/** usul_worker.playback.Playback.describe */
export type Description = {
  perTick: number
  frames: number
  long: number
  sweep: { low: number; high: number; turns: number } | null
  hits: Record<string, number>
  tracks: Record<string, { sums: boolean; duckedBy: string | null; gain: number; filters: Biquad[]; swept: boolean }>
}
export type Whole = { samples: Samples; ducking: Ducking[]; gain: number }

export type Ask =
  | { method: 'open'; payload: string }
  | { method: 'describe'; song: string; index: number }
  | { method: 'whole'; song: string; index: number; track: string }
  | { method: 'voice'; index: number; track: string; notes: string; near: string }
  | { method: 'level'; exact: boolean }
  | { method: 'forget' }
export type Answer = string | Samples | Whole | null

export type ToEngine = { type: 'start'; files: PythonFiles; composer: MessagePort }
export type FromEngine = { type: 'ready'; numbers: string } | { type: 'failed'; reason: string }
export type Asked = { id: number; ask: Ask }
export type Answered = { id: number; answer: Answer } | { id: number; error: string }

export type ToComposer =
  | { type: 'start'; engine: MessagePort; mixer: MessagePort }
  | { type: 'open'; payload: string }
  | { type: 'part'; song: Song; index: number }
  | { type: 'edit'; edit: number; song: Song }

/** How a track follows its notes: with sounds that are there, with new ones, or as a whole. */
export type Way = 'known' | 'new' | 'whole'
export type FromComposer =
  | { type: 'opened'; answer: string }
  | { type: 'playable'; index: number; ms: number }
  /** Everything of the part is there: its sounds, and the exact level. */
  | { type: 'complete'; index: number; kept: Kept }
  | { type: 'planned'; edit: number; ways: Record<string, Way> }
  | { type: 'failed'; reason: string }
/** Bytes. */
export type Kept = { voices: number; buffers: number; sounds: number }

export type ToMixer =
  | { type: 'start'; frames: number; long: number; sweep: Description['sweep'] }
  | { type: 'set'; track: string; samples: Samples; gain: number; filters: Biquad[]; swept: boolean; curves: number[] }
  | { type: 'add'; track: string; at: number; samples: Samples; factor: number }
  | { type: 'curve'; number: number; at: number; values: Samples }
  | { type: 'levels'; levels: Levels }
  | { type: 'done'; edit: number; track: string }
export type State = {
  frames: number
  long: number
  sweep: Description['sweep']
  curves: Samples[]
  levels: Levels
  tracks: { track: string; samples: Samples; gain: number; filters: Biquad[]; swept: boolean; curves: number[] }[]
}
export type FromMixer =
  | { type: 'heard'; edit: number; track: string; at: number }
  | { type: 'recorded'; samples: Samples; at: number }
  | ({ type: 'state' } & State)
