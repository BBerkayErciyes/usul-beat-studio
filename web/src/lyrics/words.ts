import type { Job, Lyrics, SavedSong } from '../api/beatApi.ts'
import { FLOWS, SCHEMES } from './bars.ts'

export const NO_WORDS: Lyrics = { flow: 'normal', parts: {} }

/** Only the parts that have words. An empty field is none. */
export const withWords = ({ flow, parts }: Lyrics): Lyrics => ({
  flow,
  parts: Object.fromEntries(Object.entries(parts).filter(([, { text }]) => text.trim())),
})

/** Without words the flow says nothing, and a title is only the name in one language. */
function contentOf(words: Lyrics | undefined): string {
  const parts = Object.entries(withWords(words ?? NO_WORDS).parts).map(([id, { text, scheme }]) => [id, text, scheme])
  return parts.length > 0 ? JSON.stringify([words?.flow, parts]) : ''
}

export const hasWords = (words: Lyrics | undefined) => contentOf(words) !== ''

/** To read, and for a file. The parts in the order of the song. */
export const textOf = (words: Lyrics): string =>
  Object.entries(withWords(words).parts)
    .sort(([one], [other]) => Number(one) - Number(other))
    .map(([, { title, text }]) => `[${title}]\n${text.trimEnd()}\n`)
    .join('\n')

/** What was typed and is not with a saved song. */
export type Typed = Readonly<{ words: Lyrics; isUnsaved: boolean }>

const typed = new Map<string, Typed>()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((listener) => listener())

/** The words of the open song until somebody saves them. They are nowhere else, and go with the page. */
export const typedWords = {
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  get: (id: string) => typed.get(id),
  unsaved: (id: string) => (typed.get(id)?.isUnsaved ? typed.get(id) : undefined),
  set(id: string, words: Lyrics, saved: Lyrics | undefined) {
    typed.set(id, { words, isUnsaved: contentOf(words) !== contentOf(saved) })
    tell()
  },
  forget(id: string) {
    if (typed.delete(id)) tell()
  },
}

type Recipe = Pick<Job, 'styleId' | 'seed' | 'length'>

/** Before a text belonged to a saved song, this browser kept it for every song with the same parts. */
function fromBrowser({ styleId, seed, length }: Recipe): Lyrics | null {
  try {
    const place = ['usul-beat-lyrics', styleId, seed, length].join(':')
    const kept = JSON.parse(localStorage.getItem(place) ?? 'null') as Lyrics | null
    if (!kept || !FLOWS.includes(kept.flow)) return null
    const parts = Object.entries(kept.parts).filter(
      ([, { text, scheme }]) => typeof text === 'string' && SCHEMES.includes(scheme),
    )
    return { flow: kept.flow, parts: Object.fromEntries(parts) }
  } catch {
    return null
  }
}

/** Words that were written for a song with the same parts. They fit, whatever its sounds and notes are. */
export function earlierWords(job: Job, songs: readonly SavedSong[]): Lyrics | null {
  const alike = songs.find(
    (song) =>
      song.jobId !== job.id &&
      song.styleId === job.styleId &&
      song.seed === job.seed &&
      song.length === job.length &&
      hasWords(song.lyrics),
  )
  const words = alike?.lyrics ?? fromBrowser(job)
  return words && hasWords(words) ? words : null
}
