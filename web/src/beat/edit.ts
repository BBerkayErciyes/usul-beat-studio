import { DARBUKA, TRAP, type Stroke } from './pattern.ts'
import type { Timeline } from './timeline.ts'

export type Role = 'anchor' | 'optional' | 'fill' | 'user'

/** One stroke. It sounds at `gridTick + offset`, counted around the loop. */
export type BeatEvent = {
  /** Ticks since the start of the beat. */
  gridTick: number
  offset: number
  stroke: Stroke
  role: Role
  /** 1 to 127. */
  velocity: number
}

export type Control = { stroke: Stroke; gainDb: number; semitones: number; muted: boolean }

/** Sound controls. Strokes that are not listed are neutral. */
export type Mix = { darbukaSemitones: number; strokes: readonly Control[] }

/** What a person can change, and what is saved. The worker and the backend check the same limits. */
export type Edit = {
  events: readonly BeatEvent[]
  mix: Mix
  /** Id of the kit. */
  kit: string
}

export const NEUTRAL_MIX: Mix = { darbukaSemitones: 0, strokes: [] }
export const MAX_EVENTS = 1024
/** Less than half of a step, so every stroke belongs to one step. */
export const MAX_OFFSET = 59
/** A MIDI note needs an end before the next one of the same pitch. */
const MIN_DISTANCE = 2

export const STRENGTHS = { soft: 45, normal: 80, strong: 115 } as const
export type Strength = keyof typeof STRENGTHS

export function strengthOf(velocity: number): Strength {
  if (velocity <= 62) return 'soft'
  return velocity <= 97 ? 'normal' : 'strong'
}

export function nextStrength(velocity: number): number {
  const next = { soft: 'normal', normal: 'strong', strong: 'soft' } as const
  return STRENGTHS[next[strengthOf(velocity)]]
}

/** The generator writes trap drums for this meter only, and the server accepts them there only. */
export function rowsFor({ meter }: Timeline): readonly Stroke[] {
  return meter[0] === 4 && meter[1] === 4 ? [...DARBUKA, ...TRAP] : DARBUKA
}

export const totalTicks = (timeline: Timeline) => timeline.ticksPerBar * timeline.bars

/** The tick where a stroke sounds. */
export function positionOf({ gridTick, offset }: Pick<BeatEvent, 'gridTick' | 'offset'>, total: number): number {
  return (gridTick + offset + total) % total
}

export function eventAt(events: readonly BeatEvent[], stroke: Stroke, gridTick: number): BeatEvent | undefined {
  return events.find((event) => event.stroke === stroke && event.gridTick === gridTick)
}

/** Adds a stroke. Without room for it the same list comes back. */
export function addEvent(events: readonly BeatEvent[], added: BeatEvent, total: number): readonly BeatEvent[] {
  const isTaken = events.some((event) => {
    if (event.stroke !== added.stroke) return false
    const distance = Math.abs(positionOf(event, total) - positionOf(added, total))
    return event.gridTick === added.gridTick || Math.min(distance, total - distance) < MIN_DISTANCE
  })
  return isTaken || events.length >= MAX_EVENTS ? events : [...events, added]
}

export function newEvent(stroke: Stroke, gridTick: number, velocity: number, offset = 0): BeatEvent {
  return { gridTick, offset, stroke, role: 'user', velocity }
}

/** Removes the stroke at this place, or adds one if there is none. */
export function toggleEvent(
  events: readonly BeatEvent[],
  { stroke, gridTick }: Pick<BeatEvent, 'stroke' | 'gridTick'>,
  velocity: number,
  total: number,
): readonly BeatEvent[] {
  const present = eventAt(events, stroke, gridTick)
  return present
    ? events.filter((event) => event !== present)
    : addEvent(events, newEvent(stroke, gridTick, velocity), total)
}

export function withVelocity(
  events: readonly BeatEvent[],
  { stroke, gridTick }: Pick<BeatEvent, 'stroke' | 'gridTick'>,
  velocity: number,
): readonly BeatEvent[] {
  const present = eventAt(events, stroke, gridTick)
  if (!present || present.velocity === velocity) return events
  return events.map((event) => (event === present ? { ...event, velocity } : event))
}

/** Main strokes of the usul that the edited beat does not have any more. */
export function missingAnchors(original: readonly BeatEvent[], edited: readonly BeatEvent[]): BeatEvent[] {
  return original.filter(
    ({ role, stroke, gridTick }) =>
      role === 'anchor' && (DARBUKA as readonly Stroke[]).includes(stroke) && !eventAt(edited, stroke, gridTick),
  )
}

/**
 * The place of a hit that was played at `tick`. The last half step of the loop belongs to its first step. Without
 * quantize the distance to the step is kept.
 */
export function placeHit(
  tick: number,
  timeline: Timeline,
  quantize: boolean,
): Pick<BeatEvent, 'gridTick' | 'offset'> {
  const { ticksPerStep } = timeline
  const total = totalTicks(timeline)
  const step = Math.round(tick / ticksPerStep)
  const gridTick = (((step * ticksPerStep) % total) + total) % total
  const distance = Math.round(tick - step * ticksPerStep)
  const offset = quantize ? 0 : Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, distance))
  // No -0, because it is not equal to 0 in every comparison.
  return { gridTick, offset: offset || 0 }
}

const ORDER: readonly Stroke[] = ['dum', 'tek', 'ka', 'kick', 'snare', 'clap', 'closed_hat', 'open_hat']

/** The order of the worker. Takes of a sound are used in this order. */
export function sortEvents(events: readonly BeatEvent[]): BeatEvent[] {
  return [...events].sort(
    (a, b) => a.gridTick - b.gridTick || ORDER.indexOf(a.stroke) - ORDER.indexOf(b.stroke),
  )
}

export function controlOf(mix: Mix, stroke: Stroke): Control {
  return mix.strokes.find((each) => each.stroke === stroke) ?? { stroke, gainDb: 0, semitones: 0, muted: false }
}

/** Changes one stroke. A neutral one leaves the list, so that a mix without changes is empty again. */
export function withControl(mix: Mix, stroke: Stroke, changes: Partial<Omit<Control, 'stroke'>>): Mix {
  const next = { ...controlOf(mix, stroke), ...changes }
  const others = mix.strokes.filter((each) => each.stroke !== stroke)
  const isNeutral = next.gainDb === 0 && next.semitones === 0 && !next.muted
  const strokes = isNeutral ? others : [...others, next]
  return { ...mix, strokes: strokes.sort((a, b) => ORDER.indexOf(a.stroke) - ORDER.indexOf(b.stroke)) }
}

/** Tuning of a stroke. The strokes of the darbuka are one drum, so they share one more control. */
export function semitonesOf(mix: Mix, stroke: Stroke): number {
  const common = (DARBUKA as readonly Stroke[]).includes(stroke) ? mix.darbukaSemitones : 0
  return common + controlOf(mix, stroke).semitones
}

export function isSameEdit(a: Edit, b: Edit): boolean {
  const text = ({ events, mix, kit }: Edit) =>
    JSON.stringify([
      kit,
      sortEvents(events).map((e) => [e.gridTick, e.offset, e.stroke, e.velocity]),
      mix.darbukaSemitones,
      mix.strokes.map((c) => [c.stroke, c.gainDb, c.semitones, c.muted]),
    ])
  return a === b || text(a) === text(b)
}

/** The server refuses a beat without any sound. */
export function isSilent({ events, mix }: Pick<Edit, 'events' | 'mix'>): boolean {
  return events.every((event) => controlOf(mix, event.stroke).muted)
}
