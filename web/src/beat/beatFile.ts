import type { BeatEvent, Edit } from './edit.ts'
import type { Stroke } from './pattern.ts'
import type { MixPreset } from './preset.ts'

/** The part of beat.json that an edit needs. See contracts/schemas/beat.file.v3.schema.json. */
export type BeatFile = {
  edit: Edit
  /** Names the files with the sounds that made the beat. */
  kitChecksum: string
  /** Beats of format 2 have none. */
  preset: MixPreset | null
  microsecondsPerQuarter: number
  /** Length of the WAV file. */
  frames: number
}

export class BeatFileError extends Error {
  override name = 'BeatFileError'
}

type Content = {
  format_version: number
  kit: { name: string; sha256: string }
  preset?: {
    id: string
    darbuka_semitones: number
    strokes: {
      stroke: Stroke
      gain_db: number
      shelf: { hz: number; gain_db: number } | null
      tail: { hold_ms: number; decay_ms: number } | null
    }[]
  } | null
  timing: { microseconds_per_quarter_note: number }
  events: { grid_tick: number; offset: number; stroke: Stroke; role: BeatEvent['role']; velocity: number }[]
  mix: {
    darbuka_semitones: number
    strokes: { stroke: Stroke; gain_db: number; semitones: number; muted: boolean }[]
  }
  wav: { frames: number }
}

function readPreset({ id, darbuka_semitones, strokes }: NonNullable<Content['preset']>): MixPreset {
  return {
    id,
    darbukaSemitones: darbuka_semitones,
    strokes: strokes.map(({ stroke, gain_db, shelf, tail }) => ({
      stroke,
      gainDb: gain_db,
      shelf: shelf && { hz: shelf.hz, gainDb: shelf.gain_db },
      tail: tail && { holdMs: tail.hold_ms, decayMs: tail.decay_ms },
    })),
  }
}

/** Null for a beat that was made before events were stored. */
export function parseBeatFile(data: ArrayBuffer): BeatFile | null {
  try {
    const file = JSON.parse(new TextDecoder().decode(data)) as Partial<Content>
    if (file.format_version === undefined) return null
    if (file.format_version !== 2 && file.format_version !== 3) {
      throw new BeatFileError(`Unknown format ${file.format_version}`)
    }
    const { kit, preset, timing, events, mix, wav } = file as Content
    return {
      kitChecksum: kit.sha256,
      preset: preset ? readPreset(preset) : null,
      microsecondsPerQuarter: timing.microseconds_per_quarter_note,
      frames: wav.frames,
      edit: {
        kit: kit.name,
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
