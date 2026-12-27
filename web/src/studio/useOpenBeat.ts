import { useSyncExternalStore } from 'react'

const PARAMETER = 'beat'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}

function open(id: string) {
  const url = new URL(window.location.href)
  if (url.searchParams.get(PARAMETER) === id) return
  url.searchParams.set(PARAMETER, id)
  window.history.pushState(null, '', url)
  listeners.forEach((listener) => listener())
}

/** The open beat lives in the URL, so it survives a reload and the back button works. */
export function useOpenBeat(): [string | null, (id: string) => void] {
  const id = useSyncExternalStore(subscribe, () => {
    const value = new URLSearchParams(window.location.search).get(PARAMETER)
    return value && UUID.test(value) ? value : null
  })
  return [id, open]
}
