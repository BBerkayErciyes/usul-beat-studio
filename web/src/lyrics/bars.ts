import { countSyllables, innerRhymes, rhymeOf, type Rhyme } from './turkish.ts'

export const FLOWS = ['calm', 'normal', 'dense'] as const
export type Flow = (typeof FLOWS)[number]
export const SCHEMES = ['AABB', 'ABAB', 'AAAA'] as const
export type Scheme = (typeof SCHEMES)[number]
export type Range = readonly [min: number, max: number]

/** Below 110 BPM, up to 150, and above. Start values, nobody who raps has corrected them yet. */
const SYLLABLES: Record<Flow, readonly [Range, Range, Range]> = {
  calm: [[7, 9], [5, 7], [4, 6]],
  normal: [[10, 12], [7, 10], [6, 8]],
  dense: [[13, 15], [10, 13], [8, 10]],
}

/** How many syllables fit in one bar. A hook takes the lower half. */
export function rangeOf(flow: Flow, bpm: number, isHook: boolean): Range {
  const [min, max] = SYLLABLES[flow][bpm < 110 ? 0 : bpm <= 150 ? 1 : 2]
  return isHook ? [min, Math.floor((min + max) / 2)] : [min, max]
}

/** Which bar of its four a bar has to rhyme with. The first of each letter waits for the others. */
const PARTNERS: Record<Scheme, readonly (number | null)[]> = {
  AABB: [null, 0, null, 2],
  ABAB: [null, null, 0, 1],
  AAAA: [null, 0, 1, 2],
}

export type Bar = {
  letter: string
  /** Null for a bar without words. */
  syllables: number | null
  unclear: readonly string[]
  /** Syllables above the range, or below it as a negative number. */
  off: number
  /** The number of the bar it is compared with, from 0. */
  partner: number | null
  rhyme: Rhyme | null
  /** More than one syllable longer or shorter than its partner. */
  uneven: boolean
  inner: readonly string[]
}

/** One line for each bar. Lines after the last bar are measured too, the page says that they have no place. */
export function measure(text: string, bars: number, scheme: Scheme, [min, max]: Range): Bar[] {
  const lines = text.split('\n')
  const counts = lines.map(countSyllables)
  return Array.from({ length: Math.max(bars, linesOf(text)) }, (_, index) => {
    const line = lines[index] ?? ''
    const { syllables, unclear } = counts[index] ?? { syllables: 0, unclear: [] }
    const isEmpty = syllables === 0 && unclear.length === 0
    const canCount = !isEmpty && unclear.length === 0
    const place = PARTNERS[scheme][index % 4]
    const partner = place === null ? null : index - (index % 4) + place
    const other = partner === null ? undefined : counts[partner]
    return {
      letter: scheme[index % 4],
      syllables: isEmpty ? null : syllables,
      unclear,
      off: !canCount ? 0 : syllables > max ? syllables - max : Math.min(0, syllables - min),
      partner,
      rhyme: partner === null ? null : rhymeOf(lines[partner] ?? '', line),
      uneven:
        canCount && !!other && other.syllables > 0 && other.unclear.length === 0 && Math.abs(other.syllables - syllables) > 1,
      inner: innerRhymes(line),
    }
  })
}

/** Without empty lines at the end. */
const linesOf = (text: string) => text.trimEnd().split('\n').length
