import { controlOf, type Edit } from './edit.ts'
import { TRAP, type Stroke } from './pattern.ts'

/** High frequencies change by `gainDb`, by half of it at `hz`. */
export type Shelf = { hz: number; gainDb: number }
export type Tail = { holdMs: number; decayMs: number }

/** The mix of a darbuka with trap drums. The sound controls are added to it. */
export type MixPreset = {
  id: string
  darbukaSemitones: number
  strokes: readonly { stroke: string; gainDb: number; shelf?: Shelf | null; tail?: Tail | null }[]
}

/** What the page needs to know about the kits. */
export type Kits = {
  defaultKit: string
  defaultPreset: MixPreset
  kits: readonly { id: string; offered: boolean; presets: boolean; sha256?: string | null }[]
}

/** A preset balances two groups of drums, so it needs a trap stroke that is heard. */
export function presetInUse(preset: MixPreset | null, { events, mix }: Pick<Edit, 'events' | 'mix'>): MixPreset | null {
  const isTrapHeard = events.some(
    ({ stroke }) => (TRAP as readonly Stroke[]).includes(stroke) && !controlOf(mix, stroke).muted,
  )
  return isTrapHeard ? preset : null
}

/** The preset that the server will choose for an edit, see SoundCatalog.soundAfterChange. */
export function presetAfterChange(
  before: { kit: string; preset: MixPreset | null },
  kit: string,
  kits: Kits | undefined,
  hasTrap: boolean,
): MixPreset | null {
  if (kit === before.kit) return before.preset
  const usesPreset = hasTrap && kits?.kits.find((each) => each.id === kit)?.presets
  return usesPreset ? (before.preset ?? kits.defaultPreset) : null
}
