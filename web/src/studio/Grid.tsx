import { useRef, type CSSProperties } from 'react'
import { beatNumber, FILL_BARS, rowsOf, TRAP, type Note, type Stroke } from '../beat/pattern.ts'
import { drawingOffset, type Timeline } from '../beat/timeline.ts'
import { useTexts } from '../i18n/language.ts'
import styles from './Grid.module.css'
import { light, usePlayhead, type Clock } from './playhead.ts'
import { MarkIcon } from './StrokeMark.tsx'
import { useMedia } from './useMedia.ts'

type Props = {
  timeline: Timeline
  notes: readonly Note[]
  clock: Clock
  startBar: number
  /** Without it the bars cannot be chosen, because there is nothing to play. */
  onStartBar?: (bar: number) => void
}

const isTrap = (stroke: Stroke) => (TRAP as readonly Stroke[]).includes(stroke)

/** Eight bars, one row for each stroke. The bars of a line end with a fill. */
export function Grid({ timeline, notes, clock, startBar, onStartBar }: Props) {
  const t = useTexts()
  const root = useRef<HTMLElement>(null)
  const barsPerLine = useMedia('(max-width: 699px)') ? 2 : 4
  const rows = rowsOf(notes)

  usePlayhead(clock, timeline, (move) => {
    light(root.current, move)
    root.current?.querySelectorAll<HTMLElement>('[data-playhead]').forEach((line) => {
      const isHere = Number(line.dataset.playhead) === move?.at.bar
      line.toggleAttribute('data-on', isHere)
      if (isHere) line.style.left = percent(timeline, move.at.tick)
    })
  })

  const lines = Array.from({ length: timeline.bars / barsPerLine }, (_, line) =>
    Array.from({ length: barsPerLine }, (_, bar) => line * barsPerLine + bar),
  )
  return (
    <section ref={root} className={styles.grid} aria-label={t.grid}>
      {lines.map((bars) => (
        <div key={bars[0]} className={styles.line} style={{ '--bars': barsPerLine } as CSSProperties}>
          <div className={styles.labels} aria-hidden="true">
            {rows.map((stroke) => (
              <div key={stroke} className={styles.label} data-trap={isTrap(stroke) || undefined}>
                <MarkIcon stroke={stroke} velocity={100} />
                <span data-label>{t.strokes[stroke]}</span>
              </div>
            ))}
          </div>
          {bars.map((bar) => (
            <Bar
              key={bar}
              bar={bar}
              rows={rows}
              timeline={timeline}
              notes={notes.filter((note) => note.bar === bar)}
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
  timeline: Timeline
  notes: readonly Note[]
  isStart: boolean
  onStart?: (bar: number) => void
}

function Bar({ bar, rows, timeline, notes, isStart, onStart }: BarProps) {
  const t = useTexts()
  const isFill = FILL_BARS.has(bar) && notes.length > 0
  const beats = Array.from({ length: timeline.meter[0] - 1 }, (_, beat) => (beat + 1) * timeline.ticksPerBeat)
  const share = (ticks: number) => `${(ticks / timeline.ticksPerBar) * 100}%`
  return (
    <div className={styles.bar} data-fill={isFill || undefined}>
      <div className={styles.head}>
        {onStart ? (
          <button
            type="button"
            className={styles.number}
            aria-label={`${t.startAt(bar + 1)}${isFill ? `, ${t.fill}` : ''}`}
            aria-pressed={isStart}
            onClick={() => onStart(bar)}
          >
            {bar + 1}
          </button>
        ) : (
          <span className={styles.number}>{bar + 1}</span>
        )}
        {isFill && <span className={styles.fill}>{t.fill}</span>}
      </div>
      <div className={styles.hoop} aria-hidden="true">
        {timeline.groups.map(({ size }, group) => (
          <i key={group} style={{ flexGrow: size }} data-bar={bar} data-group={group} />
        ))}
      </div>
      <div className={styles.rows} aria-hidden="true">
        {timeline.groups.map(({ start, end }, group) => (
          <i
            key={group}
            className={styles.group}
            style={{ left: share(start), width: share(end - start) }}
            data-bar={bar}
            data-group={group}
          />
        ))}
        {beats.map((tick) => (
          <i
            key={tick}
            className={styles.beat}
            style={{ left: share(tick) }}
            data-group-start={timeline.groups.some(({ start }) => start === tick) || undefined}
          />
        ))}
        {rows.map((stroke) => (
          <div key={stroke} className={styles.row} data-row={stroke} data-trap={isTrap(stroke) || undefined}>
            {notes
              .filter((note) => note.stroke === stroke)
              .map((note) => (
                <span
                  key={note.id}
                  className={styles.mark}
                  style={{ left: percent(timeline, note.tick) }}
                  data-bar={bar}
                  data-tick={note.tick}
                >
                  <MarkIcon stroke={stroke} velocity={note.velocity} />
                </span>
              ))}
          </div>
        ))}
        <i className={styles.playhead} data-playhead={bar} />
      </div>
      {notes.length > 0 && (
        <p className="visually-hidden">
          {t.bar(bar + 1)}
          {isFill && `, ${t.fill}`}:{' '}
          {notes.map((note) => `${t.strokes[note.stroke]} ${beatNumber(timeline, note.tick)}`).join(', ')}
        </p>
      )}
    </div>
  )
}

function percent(timeline: Timeline, tick: number): string {
  return `${((tick + drawingOffset(timeline)) / timeline.ticksPerBar) * 100}%`
}
