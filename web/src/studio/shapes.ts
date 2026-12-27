import type { Timeline } from '../beat/timeline.ts'

/** Clockwise from the top, in the units of the drawing. */
export function point(radius: number, degrees: number): string {
  const angle = (degrees * Math.PI) / 180
  return `${(radius * Math.sin(angle)).toFixed(2)} ${(-radius * Math.cos(angle)).toFixed(2)}`
}

export function degreesOf(timeline: Timeline, tick: number): number {
  return (tick / timeline.ticksPerBar) * 360
}

/** The angles of a beat group. It starts half a step early, so that its first stroke lies inside. */
export function groupAngles(timeline: Timeline, index: number): { from: number; to: number } {
  const { start, end } = timeline.groups[index]
  const half = timeline.ticksPerStep / 2
  return { from: degreesOf(timeline, start - half), to: degreesOf(timeline, end - half) }
}

/** A slice of the drum head. */
export function slice(radius: number, from: number, to: number): string {
  const large = to - from > 180 ? 1 : 0
  return `M0 0L${point(radius, from)}A${radius} ${radius} 0 ${large} 1 ${point(radius, to)}Z`
}

/** A piece of the hoop. `gap` is cut off in drawing units, so it looks the same at both edges. */
export function hoopPiece(inner: number, outer: number, from: number, to: number, gap: number): string {
  const cut = (radius: number) => ((gap / 2 / radius) * 180) / Math.PI
  const large = to - from > 180 ? 1 : 0
  const [a, b] = [cut(outer), cut(inner)]
  return (
    `M${point(outer, from + a)}A${outer} ${outer} 0 ${large} 1 ${point(outer, to - a)}` +
    `L${point(inner, to - b)}A${inner} ${inner} 0 ${large} 0 ${point(inner, from + b)}Z`
  )
}
