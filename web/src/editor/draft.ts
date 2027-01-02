import type { Song } from './song.ts'

/** An open song with every step back and forth. */
export type Draft = Readonly<{
  past: readonly Song[]
  song: Song
  future: readonly Song[]
  /** Changes with the same name in a row are one step: a drag, or a key that is held. */
  gesture: string | null
}>

/** A song shares what did not change with the one before, so many steps cost little. */
const MAX_STEPS = 200

export const draftOf = (song: Song): Draft => ({ past: [], song, future: [], gesture: null })

export function changed(draft: Draft, song: Song, gesture: string | null = null): Draft {
  if (song === draft.song) return draft
  const goesOn = gesture !== null && gesture === draft.gesture
  return { past: goesOn ? draft.past : [...draft.past, draft.song].slice(-MAX_STEPS), song, future: [], gesture }
}

export function undone(draft: Draft): Draft {
  const song = draft.past.at(-1)
  if (!song) return draft
  return { past: draft.past.slice(0, -1), song, future: [draft.song, ...draft.future], gesture: null }
}

export function redone(draft: Draft): Draft {
  const [song, ...future] = draft.future
  if (!song) return draft
  return { past: [...draft.past, draft.song], song, future, gesture: null }
}

/** Changes that are not saved stay here while their song is open, also when the editor starts again. */
export const drafts = new Map<string, Draft>()
/** The songs whose notes differ from what is saved. An undone change is none. */
export const unsaved = new Set<string>()

export function forget(id: string): void {
  drafts.delete(id)
  unsaved.delete(id)
}
