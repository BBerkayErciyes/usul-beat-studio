import { parseMidi, MidiError } from './midi.ts'
import { createTimeline, type Timeline } from './timeline.ts'

/** From high to low, which is the order of the grid rows. */
export const DARBUKA = ['ka', 'tek', 'dum'] as const
export const TRAP = ['open_hat', 'closed_hat', 'clap', 'snare', 'kick'] as const
export type Stroke = (typeof DARBUKA)[number] | (typeof TRAP)[number]

export type Note = {
  id: number
  bar: number
  /** Ticks since the start of the bar, where the stroke sounds, groove included. */
  tick: number
  stroke: Stroke
  /** 1 to 127. */
  velocity: number
}

/** What the views draw. They know neither MIDI nor the API. */
export type Pattern = { timeline: Timeline; notes: readonly Note[] }

/** A rule of the generator rule-v1. The files do not mark fills. */
export const FILL_BARS: ReadonlySet<number> = new Set([3, 7])
export const BARS = 8

/** The same notes as in the worker's MIDI writer, see docs/design/phase-1-generator.md. */
const STROKES: Readonly<Record<number, Stroke>> = {
  64: 'dum',
  63: 'tek',
  62: 'ka',
  36: 'kick',
  38: 'snare',
  39: 'clap',
  42: 'closed_hat',
  46: 'open_hat',
}

export function patternFromMidi(data: ArrayBuffer, grouping: readonly number[]): Pattern {
  const midi = parseMidi(data)
  const [beats, unit] = midi.meter
  const bars = midi.totalTicks / ((midi.ticksPerQuarter * 4 * beats) / unit)
  if (!Number.isInteger(bars)) throw new MidiError('The file does not have whole bars')
  const timeline = createTimeline(midi.meter, grouping, bars, midi.ticksPerQuarter)
  const notes = midi.notes
    .map(({ tick, note, velocity }) => {
      const stroke = STROKES[note]
      if (!stroke) throw new MidiError(`Unknown note ${note}`)
      const bar = Math.floor(tick / timeline.ticksPerBar)
      return { bar, tick: tick - bar * timeline.ticksPerBar, stroke, velocity }
    })
    .sort((a, b) => a.bar - b.bar || a.tick - b.tick)
    .map((note, id) => ({ id, ...note }))
  return { timeline, notes }
}

/** The rows of the grid. The darbuka is always complete, trap drums appear when they are used. */
export function rowsOf(notes: readonly Note[]): Stroke[] {
  const used = new Set(notes.map((note) => note.stroke))
  return [...DARBUKA, ...TRAP.filter((stroke) => used.has(stroke))]
}

/** The beat that a note belongs to, counted from 1, as text: 3, 3.5 or 3.25. */
export function beatNumber(timeline: Timeline, tick: number): string {
  const half = timeline.ticksPerStep / 2
  return String(1 + (Math.round(tick / half) * half) / timeline.ticksPerBeat)
}
