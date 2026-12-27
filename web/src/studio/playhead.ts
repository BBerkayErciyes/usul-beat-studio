import { useEffect, useEffectEvent } from 'react'
import { drawingOffset, positionAt, type Position, type Timeline } from '../beat/timeline.ts'
import { useMedia } from './useMedia.ts'

/** Something that says which part of the loop is heard now, as a fraction. */
export type Clock = { running: boolean; read: () => number | null }

export type Move = {
  at: Position
  /** Where the lit beat group is. It changes when the playhead crosses the line of a group in the grid. */
  lit: Position
  /** Reduced motion: the picture changes on the beat only. */
  steady: boolean
}

/** A stroke counts as sounding for this many ticks. */
const HIT_TICKS = 130

/** With `steady` the playhead stands on the beat instead of moving through it. */
export function moveAt(timeline: Timeline, fraction: number, steady: boolean): Move {
  const tick = fraction * timeline.ticksPerBar * timeline.bars
  const shown = steady ? Math.floor(tick / timeline.ticksPerBeat) * timeline.ticksPerBeat : tick
  const lit = positionAt(timeline, shown + drawingOffset(timeline))
  return { at: positionAt(timeline, shown), lit, steady }
}

/** Calls `onMove` before every frame while the clock runs, and with null when it stops. */
export function usePlayhead(clock: Clock, timeline: Timeline, onMove: (move: Move | null) => void): void {
  const steady = useMedia('(prefers-reduced-motion: reduce)')
  const move = useEffectEvent(onMove)
  useEffect(() => {
    if (!clock.running) return
    let frame = 0
    const draw = () => {
      const fraction = clock.read()
      if (fraction !== null) move(moveAt(timeline, fraction, steady))
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      move(null)
    }
  }, [clock, timeline, steady])
}

/**
 * Marks the sounding strokes and the lit group below `root`. It writes attributes instead of React state,
 * because it runs for every frame.
 */
export function light(root: Element | null, move: Move | null): void {
  root?.querySelectorAll<HTMLElement | SVGElement>('[data-tick]').forEach((mark) => {
    const age = move ? move.at.tick - Number(mark.dataset.tick) : -1
    mark.toggleAttribute('data-hit', Number(mark.dataset.bar) === move?.at.bar && age >= 0 && age < HIT_TICKS)
  })
  root?.querySelectorAll<HTMLElement | SVGElement>('[data-group]').forEach((part) => {
    // The drum shows one bar, so its groups have no bar.
    const bar = part.dataset.bar === undefined || Number(part.dataset.bar) === move?.lit.bar
    part.toggleAttribute('data-lit', bar && Number(part.dataset.group) === move?.lit.group)
  })
}
