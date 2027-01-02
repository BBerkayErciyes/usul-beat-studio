import { useSyncExternalStore } from 'react'

/** The pages of the studio, in the order of their tabs. */
export const TABS = ['make', 'edit', 'words', 'saved'] as const
export type Tab = (typeof TABS)[number]

const BEAT = 'beat'
const TAB = 'tab'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const listeners = new Set<() => void>()

const here = () => window.location.pathname + window.location.search
const beatOf = (search: string) => new URLSearchParams(search).get(BEAT)

/**
 * Answers whether the open song has to be kept for now. Then it calls `go` later, if it is left all the same.
 * `keepsNotes` when the changed notes are what the next song is made of.
 */
type Guard = (go: () => void, keepsNotes: boolean) => boolean
let guard: Guard = () => false
/** What the page shows. The browser changes the address before it tells. */
let shown = here()

/** Calls `go` at once, or after somebody has agreed to lose what the open song has unsaved. */
export function leaveSong(go: () => void, keepsNotes = false): void {
  if (!guard(go, keepsNotes)) go()
}

export function guardSong(next: Guard): () => void {
  guard = next
  return () => {
    guard = () => false
  }
}

function goTo(change: (query: URLSearchParams) => void) {
  const query = new URLSearchParams(window.location.search)
  change(query)
  const address = [window.location.pathname, query.toString()].filter(Boolean).join('?')
  if (address !== here()) window.history.pushState(null, '', address)
  show()
  window.scrollTo({ top: 0, behavior: 'instant' })
}

function show() {
  shown = here()
  listeners.forEach((listener) => listener())
}

/** Back and forward. They cannot be stopped, so the address is put back while somebody is asked. */
function onPopState() {
  const wanted = window.location.search
  const before = shown
  if (beatOf(wanted) === beatOf(new URL(before, window.location.origin).search)) return show()
  const isHeld = guard(() => {
    window.history.pushState(null, '', window.location.pathname + wanted)
    show()
  }, false)
  if (isHeld) window.history.pushState(null, '', before)
  else show()
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    shown = here()
    window.addEventListener('popstate', onPopState)
  }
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
  const go = () =>
    goTo((query) => {
      query.set(BEAT, beat)
      setTab(query, TABS[0])
    })
  if (beat === beatOf(window.location.search)) go()
  else leaveSong(go)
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
