import type { LayerRow } from './engine.ts'
import { added, BASS, felt, notesOf, ticksOf, unfelt, with_, type Note, type Part } from './song.ts'

/** What the piano roll does with notes that have a pitch. Nothing here changes in place. */

/** Layers whose notes can be changed. The others are only switched. */
const WITH_NOTES = ['melody', 'counter', 'pad']
export const canEdit = ({ layer }: LayerRow) => WITH_NOTES.includes(layer)

/** Pitches that the roll shows. */
export const LOWEST = 24
export const HIGHEST = 96
/** The finest step, for a grid that is off. */
const FINE = 10
const SHORTEST = 30

export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const pitchName = (pitch: number) => `${NOTES[pitch % 12]}${Math.floor(pitch / 12) - 1}`

/** A chosen note is known by its place, because an edit makes another note of it. */
export const nameOf = (note: Note) => `${note[0]}:${note[2]}`
export type Chosen = ReadonlySet<string>
export type Changed = Readonly<{ notes: Note[]; chosen: Chosen }>

const classOf = (pitch: number) => ((pitch % 12) + 12) % 12
const inside = (pitch: number) => Math.min(HIGHEST, Math.max(LOWEST, pitch))

/** The closest pitch of the scale, the lower one of two. */
export function inScale(scale: readonly number[], pitch: number): number {
  for (let away = 0; away < 12; away++) {
    if (scale.includes(classOf(pitch - away))) return pitch - away
    if (scale.includes(classOf(pitch + away))) return pitch + away
  }
  return pitch
}

/** How many notes of the scale lie below this pitch, counted from 0. */
function stepOf(scale: readonly number[], pitch: number): number {
  return Math.floor(pitch / 12) * scale.length + scale.filter((each) => each < classOf(pitch)).length
}

function pitchAt(scale: readonly number[], step: number): number {
  return Math.floor(step / scale.length) * 12 + scale[((step % scale.length) + scale.length) % scale.length]
}

/**
 * Moves a pitch by half steps. With a scale it lands on one of its notes, and a chord that is moved goes by as many
 * steps of the scale as the note that is held, so that it stays a chord of the key.
 */
function shiftOf(scale: readonly number[] | null, held: number, by: number): (pitch: number) => number {
  if (by === 0) return (pitch) => pitch
  if (!scale) return (pitch) => pitch + by
  const target = inScale(scale, held + by)
  const steps = stepOf(scale, target) - stepOf(scale, held)
  return (pitch) => (pitch === held ? target : pitchAt(scale, stepOf(scale, pitch) + steps))
}

/** One row up or down: a half step, or the next note of the scale. */
export function nextPitch(scale: readonly number[] | null, pitch: number, direction: 1 | -1): number {
  let next = pitch + direction
  while (scale && !scale.includes(classOf(next)) && next > LOWEST && next < HIGHEST) next += direction
  return inside(next)
}

/** The place of the grid that a tick without groove belongs to. */
export const snapped = (tick: number, grid: number) => Math.round(tick / (grid || FINE)) * (grid || FINE)
export const before = (tick: number, grid: number) => Math.floor(tick / (grid || FINE)) * (grid || FINE)

/** Puts the changed notes among the others. Two notes of one pitch do not sound at the same time. */
function among(rest: readonly Note[], changed: readonly Note[]): Note[] {
  const ending = (note: Note, others: readonly Note[]): Note => {
    const next = Math.min(...others.filter((each) => each[2] === note[2] && each[0] > note[0]).map((each) => each[0]))
    return note[0] + note[1] > next ? with_(note, { length: next - note[0] }) : note
  }
  const places = new Set(changed.map(nameOf))
  const kept = rest.filter((note) => !places.has(nameOf(note)))
  return [...kept.map((note) => ending(note, changed)), ...changed.map((note) => ending(note, [...kept, ...changed]))]
}

function changing(notes: readonly Note[], chosen: Chosen, change: (note: Note) => Note): Changed {
  const isChosen = (note: Note) => chosen.has(nameOf(note))
  const changed = notes.filter(isChosen).map(change)
  return { notes: among(notes.filter((note) => !isChosen(note)), changed), chosen: new Set(changed.map(nameOf)) }
}

/** Moves the chosen notes together. `held` is the one under the mouse, and the grid counts for it. */
export function moved(part: Part, track: string, notes: readonly Note[], chosen: Chosen, held: Note, ticks: number, half: number, grid: number, scale: readonly number[] | null): Changed {
  const group = notes.filter((note) => chosen.has(nameOf(note)))
  const places = group.map((note) => unfelt(part, track, note[0]))
  const start = unfelt(part, track, held[0])
  const wished = ticks === 0 ? 0 : snapped(start + ticks, grid) - snapped(start, grid)
  const end = ticksOf(part)
  const latest = Math.max(0, end - (grid || FINE) - Math.max(...places))
  const by = Math.max(-Math.min(...places), Math.min(latest, wished))
  const shift = shiftOf(scale, held[2], half)
  return changing(notes, chosen, (note) => {
    const tick = by === 0 ? note[0] : Math.max(0, felt(part, track, unfelt(part, track, note[0]) + by))
    const length = tick === note[0] ? note[1] : Math.min(note[1], end - tick)
    return with_(note, { tick, length, pitch: inside(shift(note[2])) })
  })
}

/** Moves the ends of the chosen notes by as much as the end of the held one. */
export function resized(part: Part, track: string, notes: readonly Note[], chosen: Chosen, held: Note, ticks: number, grid: number): Changed {
  const end = ticksOf(part)
  const wished = Math.min(end, snapped(unfelt(part, track, held[0] + held[1]) + ticks, grid))
  const to = wished >= end ? end : felt(part, track, wished)
  const by = Math.max(grid || SHORTEST, to - held[0]) - held[1]
  return changing(notes, chosen, (note) => {
    const longest = Math.max(note[1], end - note[0])
    return with_(note, { length: Math.min(longest, Math.max(Math.min(SHORTEST, note[1]), note[1] + by)) })
  })
}

/** The loudest of the chosen notes gets this velocity, the others keep their distance to it. */
export function louder(notes: readonly Note[], chosen: Chosen, velocity: number): Note[] {
  const group = notes.filter((note) => chosen.has(nameOf(note)))
  const by = Math.round(velocity) - Math.max(...group.map((note) => note[3]))
  return notes.map((note) =>
    chosen.has(nameOf(note)) ? with_(note, { velocity: Math.min(127, Math.max(1, note[3] + by)) }) : note,
  )
}

export const without = (notes: readonly Note[], chosen: Chosen) => notes.filter((note) => !chosen.has(nameOf(note)))

/** A note into a track. On the 808 it takes the place of one that starts there, elsewhere chords are fine. */
export function put(track: string, notes: readonly Note[], note: Note): Note[] {
  return track === BASS ? added(notes, note) : among(notes, [note])
}

/** The note that sounds there, the one drawn last when two of them do. */
export function noteAt(notes: readonly Note[], tick: number, pitch: number): Note | undefined {
  return notes.findLast((note) => note[2] === pitch && note[0] <= tick && tick < note[0] + note[1])
}

/** The notes that a frame touches. */
export function framed(notes: readonly Note[], from: number, to: number, low: number, high: number): Chosen {
  return new Set(notes.filter((note) => note[0] < to && note[0] + note[1] > from && note[2] >= low && note[2] <= high).map(nameOf))
}

/** The pitch with as many notes of the part above it as below. */
export function middleOf(part: Part, track: string): number | null {
  const pitches = notesOf(part, track).map((note) => note[2]).sort((a, b) => a - b)
  return pitches[Math.floor(pitches.length / 2)] ?? null
}
