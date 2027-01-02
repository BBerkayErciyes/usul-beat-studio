import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useTexts } from '../i18n/language.ts'
import styles from './Editor.module.css'
import { before, framed, HIGHEST, inScale, louder, LOWEST, middleOf, moved, nameOf, nextPitch, noteAt, pitchName, put, resized, without, type Changed, type Chosen } from './roll.ts'
import { BAR, BEAT, felt, newNote, notesOf, placeText, STEP, unfelt, type Note, type Part } from './song.ts'

const ROWS = Array.from({ length: HIGHEST - LOWEST + 1 }, (_, row) => HIGHEST - row)
const ROW = 16
const DRAG = 4
/** Pixels at the end of a note that change its length. */
const EDGE = 9
const VELOCITY_STEP = 5
/** Pixels beside a bar of the lane that still belong to it. */
const NEAR = 8

type Props = {
  part: Part
  track: string
  label: string
  scale: readonly number[]
  /** Whether notes are only put on those of the scale. */
  keepsKey: boolean
  /** Ticks, 0 for none. */
  grid: number
  from: number
  bars: number
  total: number
  onMove: (bar: number) => void
  chosen: Chosen
  onChosen: (chosen: Chosen) => void
  sound: ((pitch: number) => void) | null
  change: (next: (notes: readonly Note[], part: Part) => readonly Note[] | null, gesture?: string | null) => void
  /** Over everything, such as the playhead. */
  children?: ReactNode
}

type Held = {
  x: number
  y: number
  /** What was there when the mouse went down. A drag always starts from it. */
  notes: readonly Note[]
  chosen: Chosen
  name: string
  hasMoved: boolean
} & ({ kind: 'move' | 'length'; note: Note; pitch: number } | { kind: 'frame' | 'add' } | { kind: 'velocity' })

/** Notes as bars over time and pitch. The mouse works on the field as a whole, the keys on one cursor. */
export function PianoRoll(props: Props) {
  const { part, track, grid, from, bars, total, chosen, onChosen, change } = props
  const e = useTexts().editor
  const notes = notesOf(part, track)
  const scale = props.keepsKey ? props.scale : null
  const step = grid || STEP / 4
  const start = from * BAR
  const ticks = Math.min(bars * BAR, total - start)
  const end = start + ticks
  const scroller = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLDivElement>(null)
  const cell = useRef<HTMLButtonElement>(null)
  const held = useRef<Held | null>(null)
  const [frame, setFrame] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const [cursor, setCursor] = useState(() => ({ tick: start, pitch: middleOf(part, track) ?? 60 }))
  /** A new note is as long as the last one that was touched. */
  const [length, setLength] = useState<number | null>(null)
  const follows = useRef(false)

  const at = cursor.tick >= start && cursor.tick < end ? cursor.tick : start
  const under = noteUnder(notes, at, cursor.pitch)
  const usual = length ?? [...notes].sort((a, b) => a[1] - b[1])[Math.floor(notes.length / 2)]?.[1] ?? BEAT

  const centre = useEffectEvent(() => {
    const box = scroller.current
    if (box) box.scrollTop = (HIGHEST - (middleOf(part, track) ?? cursor.pitch) + 1.5) * ROW - box.clientHeight / 2 + 48
  })
  useEffect(() => centre(), [])
  useEffect(() => {
    if (!follows.current) return
    follows.current = false
    cell.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  })

  function noteUnder(all: readonly Note[], tick: number, pitch: number): Note | undefined {
    const last = tick + step >= total ? Infinity : felt(part, track, tick + step) - 1
    // A note that starts in the cell, or one that still sounds in it.
    return all.find((note) => note[2] === pitch && note[0] >= felt(part, track, tick) - 1 && note[0] < last) ?? noteAt(all, felt(part, track, tick), pitch)
  }

  /** Ticks and pitch under the mouse. */
  function placeOf(event: PointerEvent): { tick: number; pitch: number; perPixel: number } {
    const box = field.current!.getBoundingClientRect()
    const perPixel = ticks / (box.width || 1)
    const row = Math.min(ROWS.length - 1, Math.max(0, Math.floor((event.clientY - box.top) / ROW)))
    return { tick: start + Math.min(ticks - 1, Math.max(0, (event.clientX - box.left) * perPixel)), pitch: HIGHEST - row, perPixel }
  }

  function take(result: Changed, gesture: string) {
    onChosen(result.chosen)
    change(() => result.notes, gesture)
  }

  function add(tick: number, pitch: number) {
    const note = newNote(part, track, tick, scale ? inScale(scale, pitch) : pitch, usual)
    props.sound?.(note[2])
    change((all) => put(track, all, note))
    onChosen(new Set([nameOf(note)]))
    setCursor({ tick, pitch: note[2] })
  }

  function press(event: PointerEvent<HTMLDivElement>) {
    // The cursor keeps the focus, because a note that moves is another element.
    event.preventDefault()
    cell.current?.focus({ preventScroll: true })
    const { tick, pitch, perPixel } = placeOf(event)
    const note = noteAt(notes, tick, pitch)
    if (event.button === 2) {
      if (note) change((all) => without(all, new Set([nameOf(note)])))
      return
    }
    if (event.button !== 0) return
    const base = { x: event.clientX, y: event.clientY, notes, name: crypto.randomUUID(), hasMoved: false }
    if (note && event.shiftKey) {
      const next = new Set(chosen)
      if (!next.delete(nameOf(note))) next.add(nameOf(note))
      return onChosen(next)
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    if (!note) {
      held.current = { ...base, chosen: event.shiftKey ? chosen : new Set(), kind: event.shiftKey ? 'frame' : 'add' }
      return
    }
    const group = chosen.has(nameOf(note)) ? chosen : new Set([nameOf(note)])
    onChosen(group)
    setLength(note[1])
    setCursor({ tick: before(unfelt(part, track, Math.max(start, note[0])), step), pitch })
    const fromEnd = (note[0] + note[1] - tick) / perPixel
    const isEnd = note[0] + note[1] <= end && fromEnd < Math.min(EDGE, note[1] / perPixel / 3)
    held.current = { ...base, chosen: group, kind: isEnd ? 'length' : 'move', note, pitch }
    props.sound?.(pitch)
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const now = held.current
    if (!now || now.kind === 'velocity') return
    const [dx, dy] = [event.clientX - now.x, event.clientY - now.y]
    now.hasMoved ||= Math.hypot(dx, dy) > DRAG
    if (!now.hasMoved) return
    const { tick, pitch, perPixel } = placeOf(event)
    if (now.kind === 'move') {
      const half = pitch - now.note[2]
      const result = moved(part, track, now.notes, now.chosen, now.note, dx * perPixel, half, grid, scale)
      take(result, now.name)
      const sounds = scale && half !== 0 ? inScale(scale, pitch) : pitch
      if (sounds !== now.pitch) props.sound?.(sounds)
      now.pitch = sounds
    } else if (now.kind === 'length') {
      const result = resized(part, track, now.notes, now.chosen, now.note, dx * perPixel, grid)
      take(result, now.name)
      setLength(result.notes.find((note) => nameOf(note) === nameOf(now.note))?.[1] ?? null)
    } else {
      const box = field.current!.getBoundingClientRect()
      const [x, y] = [now.x - box.left, now.y - box.top]
      const origin = { tick: start + x * perPixel, pitch: HIGHEST - Math.floor(y / ROW) }
      const inside = framed(notes, Math.min(origin.tick, tick), Math.max(origin.tick, tick), Math.min(origin.pitch, pitch), Math.max(origin.pitch, pitch))
      onChosen(new Set([...now.chosen, ...inside]))
      setFrame({ left: Math.min(x, x + dx), top: Math.min(y, y + dy), width: Math.abs(dx), height: Math.abs(dy) })
    }
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    const now = held.current
    held.current = null
    setFrame(null)
    if (!now || now.hasMoved) return
    if (now.kind === 'add') {
      const { tick, pitch } = placeOf(event)
      add(before(unfelt(part, track, tick), step), pitch)
    } else if (now.kind === 'move' && now.chosen.size > 1) onChosen(new Set([nameOf(now.note)]))
  }

  function go(tick: number, pitch: number) {
    if (tick < 0 || tick >= total || pitch < LOWEST || pitch > HIGHEST) return
    setCursor({ tick, pitch })
    follows.current = true
    const note = noteUnder(notes, tick, pitch)
    onChosen(new Set(note ? [nameOf(note)] : []))
    const bar = Math.floor(tick / BAR)
    if (bar < from || bar >= from + bars) props.onMove(Math.floor(bar / bars) * bars)
  }

  function key(event: KeyboardEvent) {
    const isChord = event.ctrlKey || event.metaKey || event.altKey
    const group: Chosen = notes.some((note) => chosen.has(nameOf(note))) ? chosen : new Set(under ? [nameOf(under)] : [])
    const first = notes.find((note) => group.has(nameOf(note)))
    const vertical = { ArrowUp: 1, ArrowDown: -1 }[event.key] as 1 | -1 | undefined
    const horizontal = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    const gesture = `key ${event.key} ${track}`
    if (isChord && (event.ctrlKey || event.metaKey) && event.code === 'KeyA') onChosen(new Set(notes.map(nameOf)))
    else if (isChord && (vertical || horizontal)) {
      if (first) {
        const half = vertical ? nextPitch(scale, first[2], vertical) - first[2] : 0
        const result = moved(part, track, notes, group, first, (horizontal ?? 0) * step, half, grid, scale)
        take(result, gesture)
        const next = result.notes.find((note) => result.chosen.has(nameOf(note)))!
        if (vertical) props.sound?.(next[2])
        const tick = before(unfelt(part, track, next[0]), step)
        setCursor({ tick, pitch: next[2] })
        follows.current = true
        const bar = Math.floor(tick / BAR)
        if (bar < from || bar >= from + bars) props.onMove(Math.floor(bar / bars) * bars)
      }
    } else if (isChord) return
    else if (event.shiftKey && vertical) {
      const loudest = Math.max(...notes.filter((note) => group.has(nameOf(note))).map((note) => note[3]))
      if (first) change((all) => louder(all, group, loudest + vertical * VELOCITY_STEP), gesture)
    } else if (event.shiftKey && horizontal) {
      if (first) take(resized(part, track, notes, group, first, horizontal * step, grid), gesture)
    } else if (vertical) go(at, cursor.pitch + vertical)
    else if (horizontal) go(before(at, step) + horizontal * step, cursor.pitch)
    else if (event.key === 'Enter') {
      if (under) change((all) => without(all, new Set([nameOf(under)])))
      else add(at, cursor.pitch)
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (first) change((all) => without(all, group))
    } else if (event.key === 'Escape') onChosen(new Set())
    else return
    event.preventDefault()
  }

  /** The bars of the velocity lane: the closest one takes the height of the mouse, chosen ones go together. */
  function velocity(event: PointerEvent<HTMLDivElement>) {
    const now = held.current
    if (now?.kind !== 'velocity') return
    const box = event.currentTarget.getBoundingClientRect()
    const perPixel = ticks / (box.width || 1)
    const level = 127 * (1 - (event.clientY - box.top) / (box.height || 1))
    const tick = start + (event.clientX - box.left) * perPixel
    const near = now.notes.filter((note) => note[0] >= start && note[0] < end && Math.abs(note[0] - tick) <= NEAR * perPixel)
    if (near.length === 0) return
    const closest = near.reduce((best, note) => (Math.abs(note[0] - tick) < Math.abs(best[0] - tick) ? note : best))
    const same = new Set(near.filter((note) => note[0] === closest[0]).map(nameOf))
    const group = [...same].some((name) => chosen.has(name)) ? chosen : same
    change((all) => louder(all, group, level), now.name)
  }

  const share = (tick: number) => `${((tick - start) / ticks) * 100}%`
  const shown = notes.filter((note) => note[0] < end && note[0] + note[1] > start)
  const isMarked = (pitch: number) => !props.scale.includes(pitch % 12)
  const textOf = (pitch: number, tick: number, note?: Note) => e.cell(isMarked(pitch) ? `${pitchName(pitch)}, ${e.outside}` : pitchName(pitch), placeText(tick), note ? note[3] : null)

  return (
    <div className={styles.roll} ref={scroller}>
      <div className={styles.rollGrid} role="group" aria-label={props.label} onKeyDown={key}>
        <span className={styles.corner} />
        <div className={styles.rollBeats} aria-hidden="true">
          {Array.from({ length: Math.ceil(ticks / BEAT) }, (_, beat) => (
            <span key={beat} data-start={beat % 4 === 0}>
              {bars > 4 ? (beat % 4 === 0 ? from + beat / 4 + 1 : '') : `${from + Math.floor(beat / 4) + 1}.${(beat % 4) + 1}`}
            </span>
          ))}
        </div>
        <div className={styles.pitches} aria-hidden="true">
          {ROWS.map((pitch) => (
            <span key={pitch} data-marked={isMarked(pitch)} data-octave={pitch % 12 === 0}>
              {pitchName(pitch)}
            </span>
          ))}
        </div>
        <div
          ref={field}
          className={styles.sheet}
          style={{ height: ROWS.length * ROW }}
          onPointerDown={press}
          onPointerMove={drag}
          onPointerUp={release}
          onPointerCancel={() => {
            held.current = null
            setFrame(null)
          }}
          onContextMenu={(event) => event.preventDefault()}
        >
          {ROWS.map((pitch, row) => isMarked(pitch) && <i key={pitch} className={styles.dark} style={{ top: row * ROW }} />)}
          {Array.from({ length: Math.round(ticks / STEP) }, (_, line) => (
            <i key={line} className={styles.line} data-kind={line % 16 === 0 ? 'bar' : line % 4 === 0 ? 'beat' : 'step'} style={{ left: share(start + line * STEP) }} />
          ))}
          <button
            ref={cell}
            type="button"
            data-cell
            className={styles.cursor}
            aria-label={textOf(cursor.pitch, at, under)}
            style={{ left: share(felt(part, track, at)), top: (HIGHEST - cursor.pitch) * ROW, width: `${(step / ticks) * 100}%` }}
          />
          {shown.map((note, number) => (
            <button
              key={number}
              type="button"
              tabIndex={-1}
              data-note
              data-slide={note[5]}
              aria-pressed={chosen.has(nameOf(note))}
              aria-label={textOf(note[2], unfelt(part, track, note[0]), note)}
              className={styles.pitched}
              style={{
                left: share(Math.max(start, note[0])),
                width: `${((Math.min(end, note[0] + note[1]) - Math.max(start, note[0])) / ticks) * 100}%`,
                top: (HIGHEST - note[2]) * ROW,
              }}
            >
              <b style={{ opacity: 0.35 + (note[3] / 127) * 0.65 }} />
            </button>
          ))}
          {frame && <i className={styles.frame} style={frame} />}
        </div>
        <span className={styles.laneLabel} aria-hidden="true">
          {e.velocity}
        </span>
        <div
          className={styles.velocities}
          aria-hidden="true"
          onPointerDown={(event) => {
            event.preventDefault()
            event.currentTarget.setPointerCapture?.(event.pointerId)
            held.current = { kind: 'velocity', x: 0, y: 0, notes, chosen, name: crypto.randomUUID(), hasMoved: true }
            velocity(event)
          }}
          onPointerMove={velocity}
          onPointerUp={() => (held.current = null)}
          onPointerCancel={() => (held.current = null)}
        >
          {shown
            .filter((note) => note[0] >= start)
            .map((note, number) => (
              <i key={number} data-chosen={chosen.has(nameOf(note))} style={{ left: share(note[0]), height: `${(note[3] / 127) * 100}%` }} />
            ))}
        </div>
        {props.children}
      </div>
    </div>
  )
}
