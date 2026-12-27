import type { Stroke } from '../beat/pattern.ts'

const LOW: ReadonlySet<Stroke> = new Set(['dum', 'kick'])

/** The shape of a stroke around 0. Its size shows the velocity, 1 to 127. Upright shapes point along y. */
export function StrokeMark({ stroke, velocity }: { stroke: Stroke; velocity: number }) {
  const size = 0.2 + 0.8 * (velocity / 127) ** 1.8
  const color = LOW.has(stroke) ? 'var(--oxblood)' : 'var(--petrol)'
  const solid = { fill: color }
  const line = { fill: 'none', stroke: color, strokeWidth: 2.4 }
  switch (stroke) {
    case 'dum':
      return <circle r={11.5 * size} {...solid} />
    case 'tek':
      return <rect x={-2.75} y={-11.5 * size} width={5.5} height={23 * size} {...solid} />
    case 'ka':
      return <rect x={-2.6} y={-9 * size - 1} width={5.2} height={18 * size + 2} {...line} strokeWidth={2} />
    case 'kick':
      return <rect x={-9 * size} y={-9 * size} width={18 * size} height={18 * size} {...solid} />
    case 'snare': {
      const end = 8 * size
      return <path d={`M${-end} ${-end}L${end} ${end}M${end} ${-end}L${-end} ${end}`} {...line} strokeWidth={3} />
    }
    case 'clap': {
      const end = 8.5 * size
      return <path d={`M${-end} ${end * 0.6}L0 ${-end * 0.6}L${end} ${end * 0.6}`} {...line} strokeWidth={3} />
    }
    case 'closed_hat':
      return <circle r={8 * size} {...solid} />
    case 'open_hat':
      return <circle r={8 * size} {...line} />
  }
}

/** A stroke outside the drum. */
export function MarkIcon({ stroke, velocity }: { stroke: Stroke; velocity: number }) {
  return (
    <svg viewBox="-12 -12 24 24" aria-hidden="true">
      <StrokeMark stroke={stroke} velocity={velocity} />
    </svg>
  )
}
