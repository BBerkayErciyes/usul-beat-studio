import { useEffect, useEffectEvent, useState } from 'react'
import { clampDelay, DELAY_LIMITS } from '../../audio/latency.ts'
import { DARBUKA, TRAP, type Stroke } from '../../beat/pattern.ts'
import { useTexts } from '../../i18n/language.ts'
import { assignKey, DEFAULT_PLAYING, keyLabel, type PlayingSettings, type Refusal } from '../../settings/playing.ts'
import styles from './Panel.module.css'
import { useKeyboardLayout } from './useKeyboardLayout.ts'

type Props = {
  playing: PlayingSettings
  onPlaying: (playing: PlayingSettings) => void
}

/** Which key plays what. */
export function KeyPanel({ playing, onPlaying }: Props) {
  const t = useTexts()
  const text = t.playing
  const layout = useKeyboardLayout()
  const [waiting, setWaiting] = useState<Stroke | null>(null)
  const [refusal, setRefusal] = useState<Refusal | null>(null)

  const press = useEffectEvent((event: KeyboardEvent) => {
    if (!waiting || ['ShiftLeft', 'ShiftRight'].includes(event.code)) return
    // Comes before every other shortcut of the page.
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.code === 'Escape' || event.code === 'Tab') return setWaiting(null)
    const next = assignKey(playing.keys, waiting, event.code)
    if ('reason' in next) return setRefusal(next as Refusal)
    setRefusal(null)
    setWaiting(null)
    onPlaying({ ...playing, keys: next })
  })
  useEffect(() => {
    if (!waiting) return
    const listener = (event: KeyboardEvent) => press(event)
    window.addEventListener('keydown', listener, { capture: true })
    return () => window.removeEventListener('keydown', listener, { capture: true })
  }, [waiting])

  return (
    <section className={styles.panel} aria-labelledby="keys">
      <h2 id="keys">{text.keys}</h2>
      <p className={styles.hint}>{text.keysHint}</p>
      <ul className={styles.keys}>
        {[...DARBUKA, ...TRAP].map((stroke) => (
          <li key={stroke}>
            <span id={`key-${stroke}`}>{t.strokes[stroke]}</span>
            <button
              type="button"
              className={styles.key}
              data-key-of={stroke}
              aria-describedby={`key-${stroke}`}
              aria-pressed={waiting === stroke}
              onBlur={() => setWaiting(null)}
              onClick={() => {
                setRefusal(null)
                setWaiting(waiting === stroke ? null : stroke)
              }}
            >
              {waiting === stroke ? text.pressKey : keyLabel(playing.keys[stroke], layout)}
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className={styles.refusal}>
        {refusal && (refusal.reason === 'taken' ? text.keyTaken(t.strokes[refusal.by]) : text.keyRefused)}
      </p>
      <button
        type="button"
        className="link"
        onClick={() => {
          setRefusal(null)
          onPlaying({ ...playing, keys: DEFAULT_PLAYING.keys })
        }}
      >
        {text.resetKeys}
      </button>
    </section>
  )
}

/** How recorded hits are treated. */
export function RecordPanel({ playing, onPlaying, onCalibrate }: Props & { onCalibrate: () => void }) {
  const t = useTexts()
  const text = t.playing
  return (
    <section className={styles.panel} aria-labelledby="recording">
      <h2 id="recording">{text.panel}</h2>
      {(['quantize', 'click'] as const).map((name) => (
        <label key={name} className={styles.check}>
          <input
            type="checkbox"
            checked={playing[name]}
            onChange={(event) => onPlaying({ ...playing, [name]: event.target.checked })}
          />
          {text[name]}
        </label>
      ))}
      <div className={styles.delay}>
        <label htmlFor="delay">{text.delay}</label>
        <DelayField
          key={playing.delay}
          delay={playing.delay}
          onDelay={(delay) => onPlaying({ ...playing, delay })}
        />
        <button type="button" className="button" onClick={onCalibrate}>
          {text.measure}
        </button>
      </div>
      <p id="delay-hint" className={styles.hint}>
        {text.delayHint}
      </p>
    </section>
  )
}

/** Takes the number when the field is left, so that a minus sign can be typed first. */
function DelayField({ delay, onDelay }: { delay: number; onDelay: (delay: number) => void }) {
  const [typed, setTyped] = useState(String(delay))
  function commit() {
    const number = Number(typed.trim().replace('−', '-'))
    const next = typed.trim() === '' || Number.isNaN(number) ? delay : clampDelay(number)
    setTyped(String(next))
    if (next !== delay) onDelay(next)
  }
  return (
    <input
      id="delay"
      type="text"
      inputMode="numeric"
      autoComplete="off"
      aria-describedby="delay-hint"
      maxLength={5}
      value={typed}
      title={`${DELAY_LIMITS.min} – ${DELAY_LIMITS.max}`}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
    />
  )
}
