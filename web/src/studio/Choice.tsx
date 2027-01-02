import { useId } from 'react'
import styles from './Choice.module.css'

type Props<T extends string> = {
  label: string
  /** Whether the label is written above the options. */
  isLabelled?: boolean
  size?: 'small' | 'wide'
  value: T
  options: readonly (readonly [id: T, text: string])[]
  onChange: (value: T) => void
}

/** One of a few, side by side. */
export function Choice<T extends string>({ label, isLabelled, size, value, options, onChange }: Props<T>) {
  const name = useId()
  return (
    <fieldset className={styles.choice} data-size={size}>
      <legend className={isLabelled ? undefined : 'visually-hidden'}>{label}</legend>
      <div>
        {options.map(([id, text]) => (
          <label key={id}>
            <input type="radio" name={name} className="visually-hidden" checked={value === id} onChange={() => onChange(id)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
