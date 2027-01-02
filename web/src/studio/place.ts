import { useSyncExternalStore } from 'react'

/** The pages of the studio, in the order of their tabs. */
export const TABS = ['make', 'edit', 'words', 'saved'] as const
export type Tab = (typeof TABS)[number]

const BEAT = 'beat'
const TAB = 'tab'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const listeners = new Set<() => void>()

const here = () => window.location.pathname + window.location.search

function goTo(change: (query: URLSearchParams) => void) {
  const query = new URLSearchParams(window.location.search)
  change(query)
  const address = [window.location.pathname, query.toString()].filter(Boolean).join('?')
  if (address !== here()) window.history.pushState(null, '', address)
  listeners.forEach((listener) => listener())
  window.scrollTo({ top: 0, behavior: 'instant' })
}

const onPopState = () => listeners.forEach((listener) => listener())

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener('popstate', onPopState)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('popstate', onPopState)
  }
}

/** The first tab is the one without a name in the address, so older links still open a song there. */
function setTab(query: URLSearchParams, tab: Tab) {
  if (tab === TABS[0]) query.delete(TAB)
  else query.set(TAB, tab)
}

/** Opens a song, where it is shown with its files. */
export function openBeat(beat: string): void {
  goTo((query) => {
    query.set(BEAT, beat)
    setTab(query, TABS[0])
  })
}

/** The open song stays. */
export function openTab(tab: Tab): void {
  goTo((query) => setTab(query, tab))
}

/** The open song and the tab live in the address, so they survive a reload and the back button works. */
export function usePlace(): { beatId: string | null; tab: Tab } {
  const search = useSyncExternalStore(subscribe, () => window.location.search)
  const query = new URLSearchParams(search)
  const beat = query.get(BEAT)
  return {
    beatId: beat && UUID.test(beat) ? beat : null,
    tab: TABS.find((tab) => tab === query.get(TAB)) ?? TABS[0],
  }
}
