import { useEffect, useEffectEvent, useSyncExternalStore } from 'react'

const BEAT = 'beat'
const VIEW = 'view'
const EDIT = 'edit'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const listeners = new Set<() => void>()

/** Asks before the page goes to another place. `leave` goes there. */
type Guard = (leave: () => void) => void
let guard: Guard | null = null
/** The address that the page shows. It is behind the browser's one when the back button was pressed. */
let shown = ''

const here = () => window.location.pathname + window.location.search

function goTo(address: string, replace = false) {
  if (address !== here()) window.history[replace ? 'replaceState' : 'pushState'](null, '', address)
  shown = address
  listeners.forEach((listener) => listener())
}

function onPopState() {
  const target = here()
  if (guard && target !== shown) {
    // The browser has already moved, so the page moves back and asks.
    window.history.pushState(null, '', shown)
    guard(() => goTo(target, true))
    return
  }
  goTo(target)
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

function address(beat: string, editing: boolean): string {
  const query = new URLSearchParams(window.location.search)
  query.set(BEAT, beat)
  if (editing) query.set(VIEW, EDIT)
  else query.delete(VIEW)
  return `${window.location.pathname}?${query}`
}

export function openBeat(beat: string): void {
  goTo(address(beat, false))
}

export function editBeat(beat: string): void {
  goTo(address(beat, true))
}

/** Shows a beat instead of the edit view, which the back button then skips. */
export function openSavedBeat(beat: string): void {
  goTo(address(beat, false), true)
}

/** The open beat lives in the address, so it survives a reload and the back button works. */
export function usePlace(): { beatId: string | null; editing: boolean } {
  const search = useSyncExternalStore(subscribe, () => window.location.search)
  const query = new URLSearchParams(search)
  const beat = query.get(BEAT)
  const beatId = beat && UUID.test(beat) ? beat : null
  return { beatId, editing: beatId !== null && query.get(VIEW) === EDIT }
}

/** While `active`, the back button calls `ask`, and the browser warns before the tab closes. */
export function useLeaveGuard(active: boolean, ask: Guard): void {
  const onLeave = useEffectEvent(ask)
  useEffect(() => {
    if (!active) return
    guard = (leave) => onLeave(leave)
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => {
      guard = null
      window.removeEventListener('beforeunload', warn)
    }
  }, [active])
}
