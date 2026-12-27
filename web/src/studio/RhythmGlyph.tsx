import type { Timeline } from '../beat/timeline.ts'
import { groupAngles, hoopPiece } from './shapes.ts'

/** The hoop of a rhythm as a small sign: one piece for each beat group. */
export function RhythmGlyph({ timeline, size }: { timeline: Timeline; size: number }) {
  return (
    <svg width={size} height={size} viewBox="-20 -20 40 40" aria-hidden="true">
      {timeline.groups.map((_, group) => {
        const { from, to } = groupAngles(timeline, group)
        return <path key={group} d={hoopPiece(12, 20, from, to, 3)} fill="currentColor" />
      })}
    </svg>
  )
}
