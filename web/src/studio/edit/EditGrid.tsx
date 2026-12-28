import { memo, useMemo, useRef, type CSSProperties, type MouseEvent } from 'react'
import { betweenSteps, existingCell, type Cell } from '../../beat/cursor.ts'
import { eventAt, positionOf, strengthOf, totalTicks, type BeatEvent } from '../../beat/edit.ts'
import { beatNumber, TRAP, type Stroke } from '../../beat/pattern.ts'
import type { Timeline } from '../../beat/timeline.ts'
import { useTexts } from '../../i18n/language.ts'
import { light, usePlayhead, type Clock } from '../playhead.ts'
import { MarkIcon } from '../StrokeMark.tsx'
import { cellOf } from './cells.ts'
import styles from './EditGrid.module.css'

type Props = {
  timeline: Timeline
  rows: readonly Stroke[]
  events: readonly BeatEvent[]
  barsPerLine: number
  cursor: Cell
  /** Shows the step of the cursor in all rows. */
  stepMode: boolean
  /** Rows that are not heard now, because of mute or solo. */
  quiet: ReadonlySet<Stroke>
  /** The key of each row. */
  keyOf: (stroke: Stroke) => string
  clock: Clock
  startBar: number
  onStartBar: (bar: number) => void
  onCell: (cell: Cell, strong: boolean) => void
}

const isTrap = (stroke: Stroke) => (TRAP as readonly Stroke[]).includes(stroke)

/** The grid as buttons, one for every step of every row and one for every hit between two steps. */
export function EditGrid(props: Props) {
  const { timeline, rows, events, barsPerLine, cursor, stepMode, quiet, keyOf, clock, startBar, onStartBar, onCell } = props
  const t = useTexts()
  const root = useRef<HTMLElement>(null)
  const { ticksPerBar, ticksPerStep, bars } = timeline
  const focusable = existingCell(cursor, events, timeline)

  // A stroke is drawn in the middle of its step, so everything that moves is half a step further.
  const share = (tick: number) => `${((tick + ticksPerStep / 2) / ticksPerBar) * 100}%`
  usePlayhead(clock, timeline, (move) => {
    light(root.current, move)
    root.current?.querySelectorAll<HTMLElement>('[data-playhead]').forEach((line) => {
      const isHere = Number(line.dataset.playhead) === move?.at.bar
      line.toggleAttribute('data-on', isHere)
      if (isHere) line.style.left = share(move.at.tick)
    })
  })

  const byBar = useMemo(
    () =>
      Array.from({ length: bars }, (_, bar) =>
        events.filter(({ gridTick }) => Math.floor(gridTick / ticksPerBar) === bar),
      ),
    [events, bars, ticksPerBar],
  )
  const lines = Array.from({ length: bars / barsPerLine }, (_, line) =>
    Array.from({ length: barsPerLine }, (_, bar) => line * barsPerLine + bar),
  )

  function click(event: MouseEvent) {
    const cell = cellOf(event.target)
    if (cell) onCell(cell, event.shiftKey)
  }

  return (
    <section
      ref={root}
      className={styles.grid}
      style={{ '--bars': barsPerLine, '--steps': ticksPerBar / ticksPerStep } as CSSProperties}
      aria-label={t.edit.grid}
      onClick={click}
    >
      {lines.map((line) => (
        <div key={line[0]} className={styles.line}>
          <div className={styles.labels} aria-hidden="true">
            {rows.map((stroke) => (
              <div
                key={stroke}
                className={styles.label}
                data-trap={isTrap(stroke) || undefined}
                data-quiet={quiet.has(stroke) || undefined}
              >
                <MarkIcon stroke={stroke} velocity={100} />
                <span data-label>{t.strokes[stroke]}</span>
                <kbd>{keyOf(stroke)}</kbd>
              </div>
            ))}
          </div>
          {line.map((bar) => (
            <Bar
              key={bar}
              bar={bar}
              rows={rows}
              quiet={quiet}
              timeline={timeline}
              events={byBar[bar]}
              cursorStroke={Math.floor(focusable.gridTick / ticksPerBar) === bar ? focusable.stroke : null}
              cursorTick={Math.floor(focusable.gridTick / ticksPerBar) === bar ? focusable.gridTick : -1}
              showsCursor={stepMode}
              isStart={bar === startBar}
              onStart={onStartBar}
            />
          ))}
        </div>
      ))}
    </section>
  )
}

type BarProps = {
  bar: number
  rows: readonly Stroke[]
  quiet: ReadonlySet<Stroke>
  timeline: Timeline
  events: readonly BeatEvent[]
  cursorStroke: Stroke | null
  cursorTick: number
  showsCursor: boolean
  isStart: boolean
  onStart: (bar: number) => void
}

const Bar = memo(function Bar(props: BarProps) {
  const { bar, rows, quiet, timeline, events, cursorStroke, cursorTick, showsCursor, isStart, onStart } = props
  const t = useTexts()
  const { ticksPerBar, ticksPerStep, ticksPerBeat } = timeline
  const share = (ticks: number) => `${(ticks / ticksPerBar) * 100}%`
  const steps = Array.from({ length: ticksPerBar / ticksPerStep }, (_, step) => step * ticksPerStep)
  const total = totalTicks(timeline)

  return (
    <div className={styles.bar} role="group" aria-label={t.bar(bar + 1)}>
      <button
        type="button"
        className={styles.number}
        aria-label={t.startAt(bar + 1)}
        aria-pressed={isStart}
        onClick={() => onStart(bar)}
      >
        {bar + 1}
      </button>
      <div className={styles.hoop} aria-hidden="true">
        {timeline.groups.map(({ size }, group) => (
          <i key={group} style={{ flexGrow: size }} data-bar={bar} data-group={group} />
        ))}
      </div>
      <div className={styles.rows}>
        {timeline.groups.map(({ start, end }, group) => (
          <i
            key={group}
            className={styles.group}
            style={{ left: share(start), width: share(end - start) }}
            data-bar={bar}
            data-group={group}
          />
        ))}
        {showsCursor && cursorTick >= 0 && (
          <i
            className={styles.cursor}
            data-cursor
            style={{ left: share((Math.floor(cursorTick / ticksPerStep) * ticksPerStep) % ticksPerBar) }}
          />
        )}
        {rows.map((stroke) => (
          <div
            key={stroke}
            className={styles.row}
            data-row={stroke}
            data-trap={isTrap(stroke) || undefined}
            data-quiet={quiet.has(stroke) || undefined}
          >
            {[...steps, ...betweenSteps(events, stroke, timeline).map((tick) => tick - bar * ticksPerBar)].map(
              (tick) => {
                const gridTick = bar * ticksPerBar + tick
                const event = eventAt(events, stroke, gridTick)
                const sounding = event && positionOf(event, total)
                const isStep = tick % ticksPerStep === 0
                return (
                  <button
                    key={tick}
                    type="button"
                    className={styles.cell}
                    style={isStep ? { left: share(tick) } : { left: share(tick + ticksPerStep / 4) }}
                    data-cell={stroke}
                    data-grid-tick={gridTick}
                    data-between={!isStep || undefined}
                    data-line={tick % ticksPerBeat === 0 ? 'beat' : undefined}
                    data-group-start={timeline.groups.some(({ start }) => start === tick) || undefined}
                    tabIndex={stroke === cursorStroke && gridTick === cursorTick ? 0 : -1}
                    aria-pressed={event !== undefined}
                    aria-label={t.edit.cell(
                      t.strokes[stroke],
                      bar + 1,
                      beatNumber(timeline, tick),
                      event && t.edit.strengths[strengthOf(event.velocity)],
                    )}
                  >
                    {event && (
                      <span
                        className={styles.mark}
                        style={{ '--shift': event.offset / ticksPerStep } as CSSProperties}
                        data-bar={Math.floor(sounding! / ticksPerBar)}
                        data-tick={sounding! % ticksPerBar}
                      >
                        <MarkIcon stroke={stroke} velocity={event.velocity} />
                      </span>
                    )}
                  </button>
                )
              },
            )}
          </div>
        ))}
        <i className={styles.playhead} data-playhead={bar} />
      </div>
    </div>
  )
})
