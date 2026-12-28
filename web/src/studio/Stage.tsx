import type { ReactNode } from 'react'
import type { Usul } from '../api/beatApi.ts'
import { useTexts } from '../i18n/language.ts'
import { Grouping } from './Grouping.tsx'
import styles from './Stage.module.css'

type Props = {
  usul?: Usul
  /** Who wrote the drum kit of the open beat, if it has one. */
  drums?: string
  drum: ReactNode
  children: ReactNode
}

export function Stage({ usul, drums, drum, children }: Props) {
  const t = useTexts()
  const rhythm = usul && (t.rhythms[usul.id] ?? { title: usul.name, detail: '' })

  return (
    <section className={styles.stage}>
      <h1 className={styles.name}>{t.title}</h1>
      <div className={styles.drum}>{drum}</div>
      <div className={styles.side}>
        {rhythm && (
          <header className={styles.rhythm}>
            <h2>{rhythm.title}</h2>
            <p className={styles.grouping}>
              <Grouping sizes={usul.grouping} />
            </p>
            <p>{drums ? `${rhythm.detail}. ${t.drums}: ${drums}` : rhythm.detail}</p>
          </header>
        )}
        {children}
        {usul && !usul.verifiedByMusician && <p className="small-print">{t.notReviewed}</p>}
      </div>
    </section>
  )
}
