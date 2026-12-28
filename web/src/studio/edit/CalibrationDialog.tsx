import { useEffect, useRef, useState } from 'react'
import { clickBuffer } from '../../audio/click.ts'
import { measureDelay } from '../../audio/latency.ts'
import type { LoopPlayer } from '../../audio/loopPlayer.ts'
import { useTexts } from '../../i18n/language.ts'
import styles from './Dialog.module.css'

const CLICKS = 12
const INTERVAL = 0.6
/** Time for the last tap, in milliseconds. */
const LAST_TAP = 400

type Phase = { name: 'ready' | 'tapping' | 'failed' } | { name: 'done'; delay: number }
type Props = { player: LoopPlayer; onUse: (delay: number) => void; onClose: () => void }

/** Measures how late the hits of a person arrive, by tapping along with a click. */
export function CalibrationDialog({ player, onUse, onClose }: Props) {
  const t = useTexts()
  const text = t.playing.calibration
  const dialog = useRef<HTMLDialogElement>(null)
  const pad = useRef<HTMLButtonElement>(null)
  const taps = useRef<number[]>([])
  const cancel = useRef<() => void>(() => {})
  const [phase, setPhase] = useState<Phase>({ name: 'ready' })
  const [count, setCount] = useState(0)

  useEffect(() => {
    dialog.current?.showModal()
    return () => cancel.current()
  }, [])
  useEffect(() => {
    if (phase.name === 'tapping') pad.current?.focus()
  }, [phase.name])

  function start() {
    cancel.current()
    taps.current = []
    setCount(0)
    const { times, stop } = player.playClicks(clickBuffer('bar'), CLICKS, INTERVAL)
    const timer = setTimeout(
      () => {
        const delay = measureDelay(times, taps.current)
        setPhase(delay === null ? { name: 'failed' } : { name: 'done', delay })
      },
      (CLICKS + 1) * INTERVAL * 1000 + LAST_TAP,
    )
    cancel.current = () => {
      clearTimeout(timer)
      stop()
    }
    setPhase({ name: 'tapping' })
  }

  function tap(timeStamp: number) {
    const heard = player.heardAt(timeStamp)
    if (heard === null) return
    taps.current.push(heard)
    setCount(taps.current.length)
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="calibration" onClose={onClose}>
      <h2 id="calibration">{text.title}</h2>
      {phase.name === 'tapping' ? (
        <button
          ref={pad}
          type="button"
          className={styles.pad}
          onKeyDown={(event) => {
            if (event.key === 'Tab' || event.key === 'Escape' || event.ctrlKey || event.metaKey) return
            event.preventDefault()
            if (!event.repeat) tap(event.timeStamp)
          }}
          onPointerDown={(event) => tap(event.timeStamp)}
        >
          <strong>{text.tap}</strong>
          <span data-taps>{text.taps(count)}</span>
        </button>
      ) : (
        <p role="status">
          {phase.name === 'ready' && text.intro}
          {phase.name === 'failed' && text.failed}
          {phase.name === 'done' && text.result(phase.delay)}
        </p>
      )}
      <div className={styles.actions}>
        {phase.name === 'done' && (
          <button
            type="button"
            className="button button-strong"
            onClick={() => {
              onUse(phase.delay)
              dialog.current?.close()
            }}
          >
            {text.use(phase.delay)}
          </button>
        )}
        {phase.name !== 'tapping' && (
          <button
            type="button"
            className={phase.name === 'done' ? 'button' : 'button button-strong'}
            onClick={start}
          >
            {phase.name === 'ready' ? text.start : text.again}
          </button>
        )}
        <button type="button" className="button" onClick={() => dialog.current?.close()}>
          {t.edit.close}
        </button>
      </div>
    </dialog>
  )
}
