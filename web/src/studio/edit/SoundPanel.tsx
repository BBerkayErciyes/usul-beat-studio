import { useId, type ReactNode } from 'react'
import { controlOf, withControl, type Mix } from '../../beat/edit.ts'
import { DARBUKA, type Stroke } from '../../beat/pattern.ts'
import { useTexts } from '../../i18n/language.ts'
import { MarkIcon } from '../StrokeMark.tsx'
import panel from './Panel.module.css'
import styles from './SoundPanel.module.css'

type Props = {
  mix: Mix
  /** The choice of the kit. */
  children: ReactNode
  rows: readonly Stroke[]
  solo: ReadonlySet<Stroke>
  /** `slider` names what is moved, so that one drag is one step of undo. */
  onMix: (change: (mix: Mix) => Mix, slider?: string) => void
  onSolo: (solo: ReadonlySet<Stroke>) => void
}

const GAIN = { min: -24, max: 6 }
const TUNING = { min: -6, max: 6 }
const isDarbuka = (stroke: Stroke) => (DARBUKA as readonly Stroke[]).includes(stroke)

/** Volume, tuning, mute and solo. Solo is for listening and never part of the beat. */
export function SoundPanel({ mix, children, rows, solo, onMix, onSolo }: Props) {
  const t = useTexts()
  const text = t.sound
  const trap = rows.filter((stroke) => !isDarbuka(stroke))

  function toggleSolo(stroke: Stroke) {
    const next = new Set(solo)
    if (!next.delete(stroke)) next.add(stroke)
    onSolo(next)
  }

  const row = (stroke: Stroke) => {
    const control = controlOf(mix, stroke)
    const name = t.strokes[stroke]
    return (
      <div key={stroke} role="group" aria-label={name} className={styles.stroke} data-sound={stroke}>
        <div className={styles.head}>
          <MarkIcon stroke={stroke} velocity={100} />
          <strong>{name}</strong>
          <button
            type="button"
            className={styles.toggle}
            aria-pressed={control.muted}
            onClick={() => onMix((mix) => withControl(mix, stroke, { muted: !control.muted }))}
          >
            {text.mute}
          </button>
          <button
            type="button"
            className={styles.toggle}
            aria-pressed={solo.has(stroke)}
            onClick={() => toggleSolo(stroke)}
          >
            {text.solo}
          </button>
        </div>
        <Knob
          label={text.volume}
          value={control.gainDb}
          unit="dB"
          {...GAIN}
          onChange={(gainDb) => onMix((mix) => withControl(mix, stroke, { gainDb }), `gain ${stroke}`)}
        />
        <Knob
          label={text.tuning}
          value={control.semitones}
          unit={text.semitones}
          {...TUNING}
          onChange={(semitones) => onMix((mix) => withControl(mix, stroke, { semitones }), `tuning ${stroke}`)}
        />
      </div>
    )
  }

  return (
    <section className={panel.panel} aria-labelledby="sound">
      <h2 id="sound">{text.title}</h2>
      {children}
      <p className={panel.hint}>{text.hint}</p>
      <div className={styles.darbuka}>
        <Knob
          label={text.darbuka}
          value={mix.darbukaSemitones}
          unit={text.semitones}
          {...TUNING}
          onChange={(darbukaSemitones) => onMix((mix) => ({ ...mix, darbukaSemitones }), 'tuning darbuka')}
        />
        {rows.filter(isDarbuka).map(row)}
      </div>
      {trap.length > 0 && <div className={styles.trap}>{trap.map(row)}</div>}
    </section>
  )
}

type KnobProps = {
  label: string
  value: number
  unit: string
  min: number
  max: number
  onChange: (value: number) => void
}

/** A slider in half steps with its number. A double click sets it back to 0. */
function Knob({ label, value, unit, min, max, onChange }: KnobProps) {
  const id = useId()
  const shown = `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)} ${unit}`
  const share = (each: number) => `${((each - min) / (max - min)) * 100}%`
  return (
    <div
      className={styles.knob}
      style={{ '--from': share(Math.min(0, value)), '--to': share(Math.max(0, value)) } as React.CSSProperties}
    >
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={0.5}
        value={value}
        aria-valuetext={shown}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        onDoubleClick={() => onChange(0)}
      />
      <output htmlFor={id}>{shown}</output>
    </div>
  )
}
