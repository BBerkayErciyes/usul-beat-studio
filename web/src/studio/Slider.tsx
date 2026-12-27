import { useId } from 'react'
import styles from './Slider.module.css'

type Props = {
  label: string
  hint?: string
  value: number
  min: number
  max: number
  step?: number
  /** Leaves out the number, where it means nothing to a person. */
  hideValue?: boolean
  onChange: (value: number) => void
}

export function Slider({ label, hint, value, min, max, step = 0.05, hideValue, onChange }: Props) {
  const id = useId()
  return (
    <div className={styles.slider}>
      <label htmlFor={id}>{label}</label>
      {!hideValue && <output htmlFor={id}>{value.toFixed(2)}</output>}
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-describedby={hint && `${id}-hint`}
        style={{ '--filled': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
    </div>
  )
}
