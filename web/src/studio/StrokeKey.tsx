import { useTexts } from '../i18n/language.ts'
import { MarkIcon } from './StrokeMark.tsx'
import styles from './StrokeKey.module.css'

const STROKES = ['dum', 'tek', 'ka'] as const

/** How to read the drum, before there is a beat on it. */
export function StrokeKey() {
  const t = useTexts()
  return (
    <>
      <p>{t.empty}</p>
      <ul className={styles.key}>
        {STROKES.map((stroke) => (
          <li key={stroke}>
            <MarkIcon stroke={stroke} velocity={110} />
            <span>
              <strong>{t.strokes[stroke]}</strong> {t.places[stroke]}
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}
