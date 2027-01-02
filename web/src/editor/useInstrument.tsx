import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import type { Player } from '../audio/player.ts'
import { useTexts } from '../i18n/language.ts'
import styles from './Editor.module.css'
import { DRUM_KEYS, english, keyNames, OCTAVE_KEYS, PITCH_KEYS, quantized, type KeyNames, type Quantize } from './keys.ts'
import { NOTES, pitchName } from './roll.ts'
import { newHit, newNote, ticksOf, with_, type Lane, type Note, type Part } from './song.ts'
import type { Single } from './useSounds.ts'

export type Played = Single
type Options = {
  player: Player
  /** Whether the keys play. */
  isOn: boolean
  playing: boolean
  part: Part
  lanes: readonly Lane[]
  /** The drums, or a track with pitches. */
  instrument: string
  /** The pitch of the first key, a C. */
  low: number
  /** The note of the scale that a key plays. */
  toKey: (pitch: number) => number
  msPerTick: number
  onOctave: (by: number) => void
  onSound: (sound: Played) => void
  onNote: (track: string, note: Note, gesture: string) => void
  onUndo: () => void
  onRedo: () => void
}

const DELAY = 'usul-beat-key-delay'
const storedDelay = () => Number(localStorage.getItem(DELAY) ?? 0) || 0
const writesText = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.matches('input:not([type=radio], [type=checkbox], [type=range]), textarea, select')

/** The computer keyboard as drums or as a piano. Returns its settings and the map of its keys. */
export function useInstrument(options: Options): ReactNode {
  const { instrument } = options
  const isPitched = instrument !== 'drums'
  const e = useTexts().editor
  const [isRecording, setRecording] = useState(false)
  const [grid, setGrid] = useState<Quantize>('16')
  const [delay, setDelay] = useState(storedDelay)
  const [nameOf, setNames] = useState<KeyNames>(() => english)
  const held = useRef(new Map<string, { track: string; note: Note; at: number; gesture: string }>())

  useEffect(() => {
    let isWanted = true
    void keyNames().then((names) => isWanted && setNames(() => names))
    return () => {
      isWanted = false
    }
  }, [])

  /** Where the loop was heard when the key went down. Null while nothing is written. */
  function place(): number | null {
    const position = options.playing && isRecording ? options.player.position() : null
    if (position === null) return null
    const total = ticksOf(options.part)
    return quantized(position * total - delay / options.msPerTick, grid, total)
  }

  const down = useEffectEvent((event: KeyboardEvent) => {
    if (!options.isOn || writesText(event.target) || event.altKey || document.querySelector('dialog[open]')) return
    if (event.ctrlKey || event.metaKey) {
      const isRedo = event.code === 'KeyY' || (event.code === 'KeyZ' && event.shiftKey)
      if (!isRedo && event.code !== 'KeyZ') return
      event.preventDefault()
      return isRedo ? options.onRedo() : options.onUndo()
    }
    if (event.repeat || event.shiftKey) return
    const tick = place()
    const gesture = `played ${event.code} ${event.timeStamp}`
    if (isPitched) {
      if (event.code in OCTAVE_KEYS) options.onOctave(OCTAVE_KEYS[event.code])
      if (!(event.code in PITCH_KEYS)) return
      const pitch = options.toKey(options.low + PITCH_KEYS[event.code])
      options.onSound({ track: instrument, lane: '', pitch })
      if (tick === null) return
      const made = newNote(options.part, instrument, tick, pitch)
      const note = grid === 'off' ? with_(made, { tick }) : made
      held.current.set(event.code, { track: instrument, note, at: event.timeStamp, gesture })
      return options.onNote(instrument, note, gesture)
    }
    const name = DRUM_KEYS[event.code]
    const lane = options.lanes.find((each) => each.lane === name || (name === 'percussion' && each.track === name))
    if (!lane) return
    options.onSound({ ...lane, pitch: 0 })
    if (tick === null) return
    const hit = newHit(options.part, lane, tick)
    options.onNote(lane.track, grid === 'off' ? with_(hit, { tick }) : hit, gesture)
  })

  /** A note is as long as its key was held. */
  const up = useEffectEvent((event: KeyboardEvent) => {
    const played = held.current.get(event.code)
    if (!played) return
    held.current.delete(event.code)
    const ticks = Math.max(60, Math.round((event.timeStamp - played.at) / options.msPerTick / 60) * 60)
    const length = Math.min(ticks, ticksOf(options.part) - played.note[0])
    options.onNote(played.track, with_(played.note, { length: Math.max(1, length) }), played.gesture)
  })

  useEffect(() => {
    const listeners = new AbortController()
    const { signal } = listeners
    window.addEventListener('keydown', (event) => down(event), { signal })
    window.addEventListener('keyup', (event) => up(event), { signal })
    return () => listeners.abort()
  }, [])

  const keys: [string, string][] =
    isPitched
      ? Object.entries(PITCH_KEYS).map(([code, half]) => [code, NOTES[half]])
      : Object.entries(DRUM_KEYS)
          .filter(([, lane]) => lane !== 'percussion' || options.lanes.some(({ track }) => track === lane))
          .map(([code, lane]) => [code, e.lanes[lane]])
  return (
    <details className={styles.keys}>
      <summary>{e.keys}</summary>
      <ul>
        {keys.map(([code, what]) => (
          <li key={code}>
            <kbd>{nameOf(code)}</kbd> {what}
          </li>
        ))}
        {isPitched && (
          <li>
            <kbd>{nameOf('Comma')}</kbd> <kbd>{nameOf('Period')}</kbd> {e.octave}
          </li>
        )}
      </ul>
      {isPitched && (
        <div className={styles.group}>
          <button type="button" className="button" aria-label={e.lower} title={e.lower} onClick={() => options.onOctave(-12)}>
            −
          </button>
          <span>{e.keysFrom(pitchName(options.low))}</span>
          <button type="button" className="button" aria-label={e.higher} title={e.higher} onClick={() => options.onOctave(12)}>
            +
          </button>
        </div>
      )}
      <p>{isPitched ? e.rollKeysHint : e.keysHint}</p>
      <div className={styles.tools}>
        <label className={styles.field}>
          <input type="checkbox" checked={isRecording} onChange={(event) => setRecording(event.target.checked)} />
          {e.record}
        </label>
        <label className={styles.field}>
          {e.quantize}
          <select value={grid} onChange={(event) => setGrid(event.target.value as Quantize)}>
            <option value="16">{e.splits[4]}</option>
            <option value="triplet">{e.splits[6]}</option>
            <option value="off">{e.quantizeOff}</option>
          </select>
        </label>
        <label className={styles.field}>
          {e.delay}
          <input
            type="number"
            min={-50}
            max={300}
            step={5}
            value={delay}
            onChange={(event) => {
              const next = Math.min(300, Math.max(-50, event.target.valueAsNumber || 0))
              setDelay(next)
              localStorage.setItem(DELAY, String(next))
            }}
          />
        </label>
      </div>
      <p className="small-print">{e.recordHint}</p>
    </details>
  )
}
