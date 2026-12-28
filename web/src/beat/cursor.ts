import type { BeatEvent } from './edit.ts'
import type { Stroke } from './pattern.ts'
import type { Timeline } from './timeline.ts'

/** A cell of the edit grid: a step, or a hit between two steps. */
export type Cell = Pick<BeatEvent, 'stroke' | 'gridTick'>
export type Direction = 'left' | 'right' | 'up' | 'down'

type GridShape = {
  timeline: Timeline
  rows: readonly Stroke[]
  events: readonly BeatEvent[]
  barsPerLine: number
}

const stepOf = (tick: number, { ticksPerStep }: Timeline) => Math.floor(tick / ticksPerStep) * ticksPerStep

/** Ticks of the hits of one row that are not on a step. */
export function betweenSteps(events: readonly BeatEvent[], stroke: Stroke, { ticksPerStep }: Timeline): number[] {
  return events.filter((e) => e.stroke === stroke && e.gridTick % ticksPerStep !== 0).map((e) => e.gridTick)
}

/** The cell itself, or its step when the hit between two steps does not exist any more. */
export function existingCell({ stroke, gridTick }: Cell, events: readonly BeatEvent[], timeline: Timeline): Cell {
  const exists = gridTick % timeline.ticksPerStep === 0 || betweenSteps(events, stroke, timeline).includes(gridTick)
  return { stroke, gridTick: exists ? gridTick : stepOf(gridTick, timeline) }
}

/** Left and right go around the loop. Up and down go on in the next line, at the same place of it. */
export function moveCell({ stroke, gridTick }: Cell, direction: Direction, shape: GridShape): Cell {
  const { timeline, rows, events, barsPerLine } = shape
  const { ticksPerStep, ticksPerBar, bars } = timeline
  const total = ticksPerBar * bars
  if (direction === 'left' || direction === 'right') {
    const steps = Array.from({ length: total / ticksPerStep }, (_, step) => step * ticksPerStep)
    const places = [...steps, ...betweenSteps(events, stroke, timeline)].sort((a, b) => a - b)
    const next = places.indexOf(gridTick) + (direction === 'right' ? 1 : -1)
    return { stroke, gridTick: places[(next + places.length) % places.length] }
  }
  const row = rows.indexOf(stroke) + (direction === 'down' ? 1 : -1)
  const line = ticksPerBar * barsPerLine
  const moved = stepOf(gridTick, timeline) + (row < 0 ? -line : row >= rows.length ? line : 0)
  return { stroke: rows[(row + rows.length) % rows.length], gridTick: (moved + total) % total }
}
