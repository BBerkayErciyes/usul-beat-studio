import { useId } from 'react'
import type { Kits } from '../beat/preset.ts'
import { useTexts } from '../i18n/language.ts'
import styles from './KitChoice.module.css'

type Props = {
  kits: Kits
  value: string
  /** The kit of a beat that is edited. It can always be chosen, also if new beats cannot have it. */
  original?: string
  /** False while the sounds of a kit cannot be loaded. */
  isReady?: (id: string) => boolean
  onChange: (id: string) => void
}

export function KitChoice({ kits, value, original, isReady = () => true, onChange }: Props) {
  const t = useTexts()
  const name = useId()
  return (
    <fieldset className={styles.kits}>
      <legend>{t.kit}</legend>
      {kits.kits
        .filter(({ id, offered }) => offered || id === original)
        .map(({ id }) => (
          <label key={id}>
            <input
              type="radio"
              name={name}
              className="visually-hidden"
              data-kit={id}
              checked={id === value}
              disabled={!isReady(id)}
              onChange={() => onChange(id)}
            />
            <span>{t.kits[id] ?? id}</span>
          </label>
        ))}
    </fieldset>
  )
}
