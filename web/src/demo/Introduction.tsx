import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { Tempo } from '../api/beatApi.ts'
import { useLanguage } from '../i18n/language.ts'
import { openBeat, usePlace } from '../studio/place.ts'
import type { DemoData } from './demoData.ts'
import type { Generator } from './generator.ts'
import styles from './Introduction.module.css'
import { INTRODUCTION } from './texts.ts'

const REPOSITORY = 'https://github.com/BBerkayErciyes/usul-beat-studio'

type Props = { generator: Generator; data: () => Promise<DemoData> }

/** Says what this demo is, how far Python is, and offers beats that need no generator. */
export function Introduction({ generator, data }: Props) {
  const { t, language } = useLanguage()
  const texts = INTRODUCTION[language]
  const { beatId } = usePlace()
  const examples = useQuery({ queryKey: ['examples'], queryFn: async () => (await data()).examples.map(describe) })

  return (
    <section className={styles.introduction} aria-labelledby="introduction">
      <h2 id="introduction">{texts.title}</h2>
      <p>
        {texts.note}{' '}
        <a href={REPOSITORY} rel="noreferrer">
          {texts.source}
        </a>
        {', '}
        <a href="THIRD_PARTY_NOTICES.txt">{texts.licenses}</a>
      </p>
      <Loading generator={generator} />
      {examples.data && (
        <>
          <h3>{texts.examples}</h3>
          <ul>
            {examples.data.map(({ id, usul, tempo, kit }) => (
              <li key={id}>
                <button
                  type="button"
                  className="link"
                  aria-current={id === beatId || undefined}
                  onClick={() => {
                    openBeat(id)
                    window.scrollTo({ top: 0 })
                  }}
                >
                  {t.rhythms[usul]?.title ?? usul}, {tempo.bpm}, {t.kits[kit] ?? kit}
                </button>
              </li>
            ))}
          </ul>
          <p className="small-print">{texts.examplesHint}</p>
        </>
      )}
    </section>
  )
}

function Loading({ generator }: { generator: Generator }) {
  const { t, language } = useLanguage()
  const texts = INTRODUCTION[language]
  const state = useSyncExternalStore(generator.subscribe, () => generator.state)
  const percent = state.phase === 'loading' ? Math.floor(state.share * 100) : 100
  const isStarting = percent === 100
  return (
    <div className={styles.loading}>
      {/* The number would be read aloud at every step, so only the changes of the state are announced. */}
      <p role="status">
        {state.phase === 'ready' ? texts.ready : state.phase === 'failed' ? texts.failed : isStarting && texts.starting}
      </p>
      {state.phase === 'loading' && (
        <>
          {!isStarting && <p>{texts.loading(percent)}</p>}
          <progress aria-label={texts.starting} max={100} value={isStarting ? undefined : percent} />
        </>
      )}
      {state.phase === 'failed' && (
        <button type="button" className="button" onClick={() => void generator.load().catch(() => {})}>
          {t.tryAgain}
        </button>
      )}
    </div>
  )
}

function describe({ id, file }: DemoData['examples'][number]) {
  const { parameters, kit } = JSON.parse(file) as {
    parameters: { usul: string; tempo: Tempo }
    kit: { name: string }
  }
  return { id, usul: parameters.usul, tempo: parameters.tempo, kit: kit.name }
}
