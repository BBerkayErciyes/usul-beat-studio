import type { BeatEvent, Edit } from './edit.ts'
import type { Stroke } from './pattern.ts'

/** The part of beat.json that an edit needs. See contracts/schemas/beat.file.v2.schema.json. */
export type BeatFile = {
  edit: Edit
  /** Names the sounds that made the beat. */
  kit: string
  microsecondsPerQuarter: number
  /** Length of the WAV file. */
  frames: number
}

export class BeatFileError extends Error {
  override name = 'BeatFileError'
}

type Format2 = {
  format_version: number
  kit: { sha256: string }
  timing: { microseconds_per_quarter_note: number }
  events: { grid_tick: number; offset: number; stroke: Stroke; role: BeatEvent['role']; velocity: number }[]
  mix: {
    darbuka_semitones: number
    strokes: { stroke: Stroke; gain_db: number; semitones: number; muted: boolean }[]
  }
  wav: { frames: number }
}

/** Null for a beat that was made before events were stored. */
export function parseBeatFile(data: ArrayBuffer): BeatFile | null {
  try {
    const file = JSON.parse(new TextDecoder().decode(data)) as Partial<Format2>
    if (file.format_version === undefined) return null
    if (file.format_version !== 2) throw new BeatFileError(`Unknown format ${file.format_version}`)
    const { kit, timing, events, mix, wav } = file as Format2
    return {
      kit: kit.sha256,
      microsecondsPerQuarter: timing.microseconds_per_quarter_note,
      frames: wav.frames,
      edit: {
        events: events.map(({ grid_tick, offset, stroke, role, velocity }) => ({
          gridTick: grid_tick,
          offset,
          stroke,
          role,
          velocity,
        })),
        mix: {
          darbukaSemitones: mix.darbuka_semitones,
          strokes: mix.strokes.map(({ stroke, gain_db, semitones, muted }) => ({
            stroke,
            gainDb: gain_db,
            semitones,
            muted,
          })),
        },
      },
    }
  } catch (error) {
    throw error instanceof BeatFileError ? error : new BeatFileError('beat.json cannot be read', { cause: error })
  }
}
