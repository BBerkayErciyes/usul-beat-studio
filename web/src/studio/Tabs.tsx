import type { KeyboardEvent, ReactNode } from 'react'
import type { SongLibrary } from '../api/beatApi.ts'
import { useSavedSongs } from '../api/queries.ts'
import { useTexts } from '../i18n/language.ts'
import { openTab, TABS, type Tab } from './place.ts'
import styles from './Tabs.module.css'

const STEPS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 }

export function Tabs({ current, library }: { current: Tab; library: SongLibrary | undefined }) {
  const t = useTexts()

  /** The arrows only move, because the editor loads a lot when it opens. */
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')]
    const at = tabs.findIndex((tab) => tab === event.target)
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : at + (STEPS[event.key] ?? 0)
    if (to === at) return
    event.preventDefault()
    tabs[(to + tabs.length) % tabs.length].focus()
  }

  return (
    <div className={styles.tabs} role="tablist" aria-label={t.pages} onKeyDown={move}>
      {TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={`tab-${tab}`}
          aria-controls={`page-${tab}`}
          aria-selected={tab === current}
          tabIndex={tab === current ? 0 : -1}
          onClick={() => openTab(tab)}
        >
          {t.tabs[tab]}
          {tab === 'saved' && library && <Count library={library} />}
        </button>
      ))}
    </div>
  )
}

function Count({ library }: { library: SongLibrary }) {
  const { data } = useSavedSongs(library)
  return data && ` (${data.length})`
}

type PageProps = { tab: Tab; current: Tab | null; className?: string; children: ReactNode }

/** What belongs to a tab. It is always there, so that what runs in it can go on while another one is seen. */
export function Page({ tab, current, className = '', children }: PageProps) {
  return (
    <div
      role="tabpanel"
      id={`page-${tab}`}
      aria-labelledby={`tab-${tab}`}
      className={`${styles.page} ${className}`}
      hidden={tab !== current}
    >
      {children}
    </div>
  )
}
