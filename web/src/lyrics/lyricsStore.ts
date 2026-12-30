import type { Job } from '../api/beatApi.ts'
import { FLOWS, SCHEMES, type Flow, type Scheme } from './bars.ts'

export type SongText = {
  flow: Flow
  /** By the number of the section, one line for each bar. */
  parts: Readonly<Record<string, { text: string; scheme: Scheme }>>
}
export const NO_TEXT: SongText = { flow: 'normal', parts: {} }

/** The words fit every song with the same parts, whatever its sounds and notes are. */
const placeOf = ({ styleId, seed, length }: Job) => ['usul-beat-lyrics', styleId, seed, length].join(':')

function read(stored: string | null): SongText {
  const kept = JSON.parse(stored ?? 'null') as SongText | null
  if (!kept || !FLOWS.includes(kept.flow)) return NO_TEXT
  const parts = Object.entries(kept.parts).filter(
    ([, part]) => typeof part.text === 'string' && SCHEMES.includes(part.scheme),
  )
  return { flow: kept.flow, parts: Object.fromEntries(parts) }
}

/** The texts, in this browser and nowhere else. */
export const lyricsStore = {
  load(job: Job): SongText {
    try {
      return read(localStorage.getItem(placeOf(job)))
    } catch {
      return NO_TEXT
    }
  },
  /** Throws when the browser keeps nothing, or no more. */
  save(job: Job, text: SongText): void {
    if (Object.values(text.parts).some((part) => part.text)) localStorage.setItem(placeOf(job), JSON.stringify(text))
    else localStorage.removeItem(placeOf(job))
  },
}
