import { useId } from 'react'
import type { DrumSource } from '../api/beatApi.ts'
import { useTexts } from '../i18n/language.ts'
import styles from './DrumChoice.module.css'

type Props = {
  /** The styles of the learned drums. */
  styles: readonly string[]
  source: DrumSource
  style: string
  onChange: (change: { drums: DrumSource } | { drumStyle: string }) => void
}

const SOURCES: readonly DrumSource[] = ['trap', 'learned']

/** Who writes the drum kit of the next beat. Only rhythms with a drum kit have this choice. */
export function DrumChoice({ styles: offered, source, style, onChange }: Props) {
  const t = useTexts()
  const name = useId()
  return (
    <fieldset className={styles.drums}>
      <legend>{t.drums}</legend>
      {SOURCES.map((each) => (
        <label key={each}>
          <input
            type="radio"
            name={`${name}-source`}
            className="visually-hidden"
            checked={source === each}
            onChange={() => onChange({ drums: each })}
          />
          <span>{t.drumSources[each]}</span>
        </label>
      ))}
      {source === 'learned' && (
        <>
          <div className={styles.styles} role="radiogroup" aria-label={t.drumStyle}>
            {offered.map((each) => (
              <label key={each}>
                <input
                  type="radio"
                  name={`${name}-style`}
                  className="visually-hidden"
                  checked={style === each}
                  onChange={() => onChange({ drumStyle: each })}
                />
                <span>{t.drumStyles[each] ?? each}</span>
              </label>
            ))}
          </div>
          <p className={styles.source}>{t.drumAttribution}</p>
        </>
      )}
    </fieldset>
  )
}
