import type { ReactNode } from 'react'
import type { Usul } from '../api/beatApi.ts'
import { useTexts } from '../i18n/language.ts'
import { Grouping } from './Grouping.tsx'
import styles from './Stage.module.css'

type Props = {
  usul?: Usul
  drum: ReactNode
  children: ReactNode
}

export function Stage({ usul, drum, children }: Props) {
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
            <p>{rhythm.detail}</p>
          </header>
        )}
        {children}
        {usul && !usul.verifiedByMusician && <p className={styles.review}>{t.notReviewed}</p>}
      </div>
    </section>
  )
}
