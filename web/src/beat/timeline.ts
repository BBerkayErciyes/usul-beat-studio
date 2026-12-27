/** The time grid of a beat. All positions are ticks. */
export type Timeline = {
  /** For example [9, 8]. */
  meter: readonly [number, number]
  bars: number
  ticksPerBeat: number
  ticksPerBar: number
  /** A 16th note, the smallest regular position of the generator. */
  ticksPerStep: number
  /** Beat groups of a bar. `end` is exclusive. */
  groups: readonly { size: number; start: number; end: number }[]
}

export type Position = {
  bar: number
  /** Ticks since the start of the bar. */
  tick: number
  group: number
}

export const TICKS_PER_QUARTER = 480

export function createTimeline(
  meter: readonly [number, number],
  grouping: readonly number[],
  bars: number,
  ticksPerQuarter = TICKS_PER_QUARTER,
): Timeline {
  const ticksPerBeat = (ticksPerQuarter * 4) / meter[1]
  // A grouping that does not fill the bar belongs to another meter.
  const sizes = grouping.reduce((sum, size) => sum + size, 0) === meter[0] ? grouping : [meter[0]]
  let start = 0
  const groups = sizes.map((size) => {
    const group = { size, start, end: start + size * ticksPerBeat }
    start = group.end
    return group
  })
  return {
    meter,
    bars,
    ticksPerBeat,
    ticksPerBar: ticksPerBeat * meter[0],
    ticksPerStep: ticksPerQuarter / 4,
    groups,
  }
}

/**
 * Strokes are drawn a little after the line of their beat, so that an early one stays on the right side of it.
 * A group begins at its line. More than the largest groove offset, less than half of a 32nd note.
 */
export function drawingOffset(timeline: Timeline): number {
  return timeline.ticksPerStep / 5
}

/** Reads "9/8". */
export function parseMeter(meter: string): [number, number] {
  const [beats, unit] = meter.split('/').map(Number)
  if (!(beats > 0 && unit > 0)) throw new Error(`Unknown meter ${meter}`)
  return [beats, unit]
}

/** Position of a tick counted from the start of the beat. Ticks outside the loop wrap around. */
export function positionAt(timeline: Timeline, tick: number): Position {
  const total = timeline.ticksPerBar * timeline.bars
  const inLoop = ((tick % total) + total) % total
  const bar = Math.min(Math.floor(inLoop / timeline.ticksPerBar), timeline.bars - 1)
  const inBar = inLoop - bar * timeline.ticksPerBar
  const group = timeline.groups.findIndex((each) => inBar < each.end)
  return { bar, tick: inBar, group }
}

/** Beats per minute in quarter notes to the length of a bar. */
export function barSeconds(timeline: Timeline, quartersPerMinute: number): number {
  return ((timeline.meter[0] * 4) / timeline.meter[1]) * (60 / quartersPerMinute)
}
