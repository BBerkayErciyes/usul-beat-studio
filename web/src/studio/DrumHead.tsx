import { useRef } from 'react'
import type { Note, Stroke } from '../beat/pattern.ts'
import type { Timeline } from '../beat/timeline.ts'
import styles from './DrumHead.module.css'
import { light, usePlayhead, type Clock } from './playhead.ts'
import { degreesOf, groupAngles, hoopPiece, point, slice } from './shapes.ts'
import { StrokeMark } from './StrokeMark.tsx'

const HOOP = { inner: 172, outer: 200 }
const SKIN = HOOP.inner - 3
/** Between the part that is struck for a dum and the rim. */
const MIDDLE = 113
const TRAP_RING = 238

/** Where a stroke is drawn, and how much larger than in the grid. The trap drums are outside the hoop. */
const PLACES: Record<Stroke, { radius: number; scale: number }> = {
  dum: { radius: 84, scale: 1.75 },
  tek: { radius: 142, scale: 2 },
  ka: { radius: 142, scale: 2 },
  kick: { radius: 216, scale: 1.15 },
  snare: { radius: 216, scale: 1.3 },
  clap: { radius: 216, scale: 1.3 },
  closed_hat: { radius: TRAP_RING, scale: 1.6 },
  open_hat: { radius: TRAP_RING, scale: 1.6 },
}

type Props = {
  timeline: Timeline
  /** The strokes of the whole beat. */
  notes?: readonly Note[]
  /** The bar to show. */
  bar?: number
  label: string
  clock: Clock
  /** Counts the groups but shows no playhead, because nothing sounds. */
  countsOnly?: boolean
}

function groupOf(timeline: Timeline, beat: number): number {
  return timeline.groups.findIndex(({ end }) => beat * timeline.ticksPerBeat < end)
}

/** One bar on the head of the drum, clockwise from the top. */
export function DrumHead({ timeline, notes = [], bar = 0, label, clock, countsOnly = false }: Props) {
  const root = useRef<SVGSVGElement>(null)
  const sweep = useRef<SVGPathElement>(null)
  const hand = useRef<SVGPathElement>(null)

  usePlayhead(clock, timeline, (move) => {
    light(root.current, move)
    hand.current?.toggleAttribute('data-on', move !== null && !countsOnly)
    sweep.current?.toggleAttribute('data-on', move !== null)
    if (!move) return
    // The light grows through its group, so a longer group visibly takes longer.
    const { from, to } = groupAngles(timeline, move.lit.group)
    const now = degreesOf(timeline, move.at.tick)
    const end = move.steady ? to : from + ((now - from + 360) % 360)
    sweep.current?.setAttribute('d', slice(SKIN, from, end))
    hand.current?.setAttribute('transform', `rotate(${now})`)
  })

  const beats = Array.from({ length: timeline.meter[0] }, (_, beat) => beat)
  // The trap drums are not part of the drum, so they stand around it.
  const hasTrap = notes.some((note) => PLACES[note.stroke].radius > HOOP.outer)
  const space = hasTrap ? TRAP_RING + 12 : HOOP.outer + 2
  return (
    <svg ref={root} className={styles.drum} viewBox={`${-space} ${-space} ${2 * space} ${2 * space}`} role="img" aria-label={label}>
      <circle r={SKIN} className={styles.skin} />
      <path ref={sweep} className={styles.sweep} />
      <circle r={MIDDLE} className={styles.middle} />
      {hasTrap && <circle r={TRAP_RING} className={styles.trapRing} />}
      {timeline.groups.map((_, group) => {
        const { from, to } = groupAngles(timeline, group)
        return (
          <path
            key={group}
            d={hoopPiece(HOOP.inner, HOOP.outer, from, to, 9)}
            className={styles.hoop}
            data-group={group}
          />
        )
      })}
      {beats.map((beat) => {
        const [x, y] = point((HOOP.inner + HOOP.outer) / 2, degreesOf(timeline, beat * timeline.ticksPerBeat))
          .split(' ')
        return (
          <text key={beat} x={x} y={y} className={styles.beat} data-group={groupOf(timeline, beat)}>
            {beat + 1}
          </text>
        )
      })}
      <path ref={hand} className={styles.hand} d={`M0 0V${-SKIN}`} />
      {notes.filter((note) => note.bar === bar).map((note) => {
        const { radius, scale } = PLACES[note.stroke]
        const turn = `rotate(${degreesOf(timeline, note.tick)}) translate(0 ${-radius}) scale(${scale})`
        return (
          <g key={note.id} transform={turn}>
            <g data-bar={note.bar} data-tick={note.tick} className={styles.mark}>
              <StrokeMark stroke={note.stroke} velocity={note.velocity} />
            </g>
          </g>
        )
      })}
    </svg>
  )
}
