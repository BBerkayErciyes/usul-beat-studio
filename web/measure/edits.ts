import { BASS, edit, notesOf, STEP, ticksOf, with_, type Note, type Song } from '../src/editor/song.ts'

// The edits that are measured, the same in every run. Each is one step of a person: one note or one selection.

export type Step = { name: string; track: string; song: Song; /** Starts right after the step before, while the engine works. */ isRushed: boolean }

const DRUMS = ['kick', 'snare', 'hats', 'percussion']
const SUMMED = ['lead', 'keys', 'second', 'melody', 'counter', 'pluck', 'groan', 'growl']

/** Numbers from 0 to 1 that look random (mulberry32). */
function random(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

export function* steps(opened: Song, index: number, rounds: number, seed: number): Generator<Step> {
  const next = random(seed)
  let song = opened
  const part = () => song.song.parts[index]
  const has = (track: string) => notesOf(part(), track).length > 1
  const one = <T,>(of: readonly T[]) => of[Math.floor(next() * of.length)]
  const change = (name: string, track: string, make: (notes: readonly Note[], chosen: Note) => readonly Note[], isRushed = false): Step[] => {
    if (!has(track)) return []
    const notes = notesOf(part(), track)
    const after = edit(song, index, track, make(notes, one(notes)), 'one')
    if (after === song) return []
    song = after
    return [{ name, track, song, isRushed }]
  }
  const moved = (notes: readonly Note[], chosen: Note) => {
    const step = next() < 0.5 && chosen[0] >= STEP ? -STEP : STEP
    const tick = chosen[0] + step < ticksOf(part()) ? chosen[0] + step : chosen[0] - STEP
    return notes.map((note) => (note === chosen ? with_(note, { tick }) : note))
  }
  const louder = (notes: readonly Note[], chosen: Note) =>
    notes.map((note) => (note === chosen ? with_(note, { velocity: note[3] > 80 ? note[3] - 30 : note[3] + 30 }) : note))
  const without = (notes: readonly Note[], chosen: Note) => notes.filter((note) => note !== chosen)
  const copied = (notes: readonly Note[], chosen: Note) => {
    const tick = (chosen[0] + 2 * STEP) % ticksOf(part())
    return notes.some((note) => note[0] === tick && note[4] === chosen[4]) ? louder(notes, chosen) : [...notes, with_(chosen, { tick })]
  }
  const higher = (notes: readonly Note[], chosen: Note) =>
    notes.map((note) => (note === chosen ? with_(note, { pitch: note[2] + one([-3, -2, 2, 3]) }) : note))
  const shorter = (notes: readonly Note[], chosen: Note) =>
    notes.map((note) => (note === chosen ? with_(note, { length: Math.max(60, note[1] - STEP) }) : note))

  for (let round = 0; round < rounds; round++) {
    yield* change('move', 'kick', moved)
    yield* change('velocity', 'hats', louder)
    yield* change('move', 'snare', moved)
    yield* change('delete', 'hats', without)
    yield* change('copy', 'percussion', copied)
    yield* change('pitch', BASS, higher)
    yield* change('length', BASS, shorter)
    yield* change('velocity', BASS, louder)
    const melodies = SUMMED.filter(has)
    if (melodies.length > 0) {
      yield* change('move', one(melodies), moved)
      yield* change('pitch', one(melodies), higher)
      yield* change('length', one(melodies), shorter)
    }
    // As a person who draws in the drums while the pad is still being made.
    const slow = Object.keys(part().tracks).filter((track) => ![...DRUMS, ...SUMMED, BASS, 'vinyl', 'haze', 'atmosphere'].includes(track) && has(track))
    if (slow.length > 0) {
      yield* change('pitch', one(slow), higher)
      yield* change('copy', 'kick', copied, true)
      yield* change('velocity', 'snare', louder, true)
    }
  }
}
