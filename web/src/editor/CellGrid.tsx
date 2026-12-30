import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import styles from './Editor.module.css'
import { BAR, BEAT } from './song.ts'

export type Row = { id: string; label: string; isMarked?: boolean }
export type Cell = { row: string; tick: number; width: number }
/** What stands in a cell. Null is an empty one. */
export type Content = { velocity: number; text: string } | null

type Props = {
  label: string
  rows: readonly Row[]
  /** The first bar that is seen, and how many are. */
  from: number
  bars: number
  total: number
  /** Cells of a beat, by its number in the part. */
  splits: Readonly<Record<number, number>>
  onSplit?: (beat: number) => void
  splitText: (beat: number, cells: number) => string
  cellText: (row: Row, tick: number, content: Content) => string
  contentOf: (cell: Cell) => Content
  onToggle: (cell: Cell) => void
  onRemove: (cell: Cell) => void
  onVelocity: (cell: Cell, velocity: number, gesture: string) => void
  onLength?: (cell: Cell, steps: number) => void
  onCursor: (cell: Cell) => void
  onMove: (bar: number) => void
  /** Drawn over the cells of a row. */
  marks: (row: Row, start: number, ticks: number) => ReactNode
  /** Over everything, such as the playhead. */
  children?: ReactNode
}

const DRAG = 4
const VELOCITY_STEP = 5
const cellsOf = (beat: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({ tick: beat * BEAT + (index * BEAT) / count, width: BEAT / count }))

/** Rows of steps. One cell has the focus, the arrows move it, and the marks lie over the cells. */
export function CellGrid(props: Props) {
  const { rows, from, bars, total, splits, contentOf, onVelocity, onCursor } = props
  const grid = useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = useState<{ row: string; tick: number }>({ row: rows[0].id, tick: from * BAR })
  const drag = useRef<{ y: number; velocity: number; cell: Cell; moved: boolean; name: string } | null>(null)
  /** A click follows a drag, and must not remove what was dragged. */
  const wasDrag = useRef(false)
  /** The cursor has left the bars that are seen, and gets the focus when its bar is there. */
  const follows = useRef(false)
  const start = from * BAR
  const beats = Array.from({ length: bars * 4 }, (_, index) => from * 4 + index).filter((beat) => beat * BEAT < total)
  const cells = beats.map((beat) => ({ beat, cells: cellsOf(beat, splits[beat] ?? 4) }))
  const ticks = beats.length * BEAT
  const row = rows.some(({ id }) => id === cursor.row) ? cursor.row : rows[0].id
  const seen = cells.flatMap((each) => each.cells)
  const current = seen.findLast(({ tick }) => tick <= cursor.tick) ?? seen[0]

  useEffect(() => {
    if (!follows.current) return
    follows.current = false
    grid.current?.querySelector<HTMLElement>('[data-cell][tabindex="0"]')?.focus()
  })

  function go(to: string, tick: number) {
    if (tick < 0 || tick >= total) return
    const cell = seen.findLast((each) => each.tick <= tick) ?? seen[0]
    setCursor({ row: to, tick })
    onCursor({ row: to, ...cell })
    follows.current = true
    const bar = Math.floor(tick / BAR)
    if (bar < from || bar >= from + bars) props.onMove(bar)
  }

  function key(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const cell = { row, ...current }
    const content = contentOf(cell)
    const at = rows.findIndex(({ id }) => id === row)
    const vertical = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    const horizontal = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (event.shiftKey && vertical) {
      if (content) onVelocity(cell, content.velocity - vertical * VELOCITY_STEP, `key ${row} ${cell.tick}`)
    } else if (event.shiftKey && horizontal) props.onLength?.(cell, horizontal)
    else if (vertical) go(rows[at + vertical]?.id ?? row, cell.tick)
    else if (horizontal) go(row, horizontal > 0 ? cell.tick + cell.width : cell.tick - 1)
    else if (event.key === 'Enter') props.onToggle(cell)
    else if (event.key === 'Delete' || event.key === 'Backspace') props.onRemove(cell)
    else return
    event.preventDefault()
  }

  function press(event: PointerEvent<HTMLElement>, cell: Cell) {
    wasDrag.current = false
    const content = contentOf(cell)
    if (event.button !== 0 || !content) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = { y: event.clientY, velocity: content.velocity, cell, moved: false, name: crypto.randomUUID() }
  }

  function move(event: PointerEvent) {
    const held = drag.current
    if (!held) return
    const up = held.y - event.clientY
    held.moved ||= Math.abs(up) > DRAG
    if (held.moved) onVelocity(held.cell, held.velocity + up, held.name)
  }

  function release() {
    wasDrag.current = drag.current?.moved ?? false
    drag.current = null
  }

  function click(cell: Cell) {
    setCursor({ row: cell.row, tick: cell.tick })
    onCursor(cell)
    if (!wasDrag.current) props.onToggle(cell)
    wasDrag.current = false
  }

  return (
    <div className={styles.scroll}>
      <div className={styles.grid} role="group" aria-label={props.label} ref={grid} onKeyDown={key}>
        <span />
        <div className={styles.beats}>
          {beats.map((beat) =>
            props.onSplit ? (
              <button
                key={beat}
                type="button"
                data-start={beat % 4 === 0}
                // Begins with what is written on it, for people who say the name of a button.
                aria-label={`${beatName(beat, splits[beat] ?? 4)}, ${props.splitText(beat, splits[beat] ?? 4)}`}
                title={props.splitText(beat, splits[beat] ?? 4)}
                onClick={() => props.onSplit?.(beat)}
              >
                {beatName(beat, splits[beat] ?? 4)}
              </button>
            ) : (
              <span key={beat} data-start={beat % 4 === 0}>
                {Math.floor(beat / 4) + 1}.{(beat % 4) + 1}
              </span>
            ),
          )}
        </div>
        {rows.map((each) => (
          <Fragment key={each.id}>
            <span className={styles.label} data-marked={each.isMarked}>
              {each.label}
            </span>
            <div className={styles.row} data-marked={each.isMarked}>
              {cells.map(({ beat, cells: inBeat }) => (
                <div key={beat} className={styles.beat} data-start={beat % 4 === 0}>
                  {inBeat.map(({ tick, width }) => {
                    const cell = { row: each.id, tick, width }
                    const content = contentOf(cell)
                    return (
                      <button
                        key={tick}
                        type="button"
                        data-cell
                        data-filled={content !== null}
                        tabIndex={each.id === row && tick === current.tick ? 0 : -1}
                        aria-pressed={content !== null}
                        aria-label={props.cellText(each, tick, content)}
                        onPointerDown={(event) => press(event, cell)}
                        onPointerMove={move}
                        onPointerUp={release}
                        onPointerCancel={release}
                        onClick={() => click(cell)}
                      />
                    )
                  })}
                </div>
              ))}
              {props.marks(each, start, ticks)}
            </div>
          </Fragment>
        ))}
        {props.children}
      </div>
    </div>
  )
}

function beatName(beat: number, split: number): string {
  return `${Math.floor(beat / 4) + 1}.${(beat % 4) + 1}${split === 4 ? '' : ` ×${split}`}`
}
