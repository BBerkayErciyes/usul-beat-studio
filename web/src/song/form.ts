import type { Job, Length, SongRequest, Style } from '../api/beatApi.ts'
import { KEYS, LIMITS } from '../api/limits.ts'

/** What stands in the form. An empty text leaves the choice to the seed. */
export type Form = { styleId: string; length: Length; bpm: string; key: string; seed: string }
export type InvalidField = 'bpm' | 'seed'

export const initialForm = (styles: readonly Style[]): Form => ({
  styleId: styles[0].id,
  length: '2min',
  bpm: '',
  key: '',
  seed: '',
})

const whole = (text: string, min: number, max: number) =>
  /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max

export function invalidFields({ bpm, seed }: Form, style: Style): InvalidField[] {
  const invalid: InvalidField[] = []
  if (bpm.trim() && !whole(bpm.trim(), style.tempo.min, style.tempo.max)) invalid.push('bpm')
  if (seed.trim() && !whole(seed.trim(), LIMITS.seed.min, LIMITS.seed.max)) invalid.push('seed')
  return invalid
}

export function toRequest({ styleId, length, bpm, key, seed }: Form): SongRequest {
  return {
    styleId,
    length,
    ...(bpm.trim() && { bpm: Number(bpm) }),
    ...(key && { key }),
    ...(seed.trim() && { seed: Number(seed) }),
  }
}

/** The settings of a song, so that it can be made again or changed. Older beats have none. */
export function formOf(job: Job, styles: readonly Style[]): Form | null {
  if (!job.styleId || !styles.some((style) => style.id === job.styleId)) return null
  return {
    styleId: job.styleId,
    length: job.length ?? '2min',
    bpm: job.bpm === undefined || job.bpm === null ? '' : String(job.bpm),
    key: job.key && (KEYS as readonly string[]).includes(job.key) ? job.key : '',
    seed: String(job.seed),
  }
}
