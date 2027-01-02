import { useEffect, useRef, useState } from 'react'
import { useFrame } from './useFrame.ts'

const STORED = 'usul-beat-follow'

function stored(): boolean {
  try {
    return localStorage.getItem(STORED) === 'on'
  } catch {
    return false
  }
}

/** Whether the pages go along with the music. Every page has the same answer, and the browser keeps it. */
export function useFollowing(): [isOn: boolean, set: (isOn: boolean) => void] {
  const [isOn, setOn] = useState(stored)
  return [
    isOn,
    (next) => {
      setOn(next)
      try {
        localStorage.setItem(STORED, next ? 'on' : 'off')
      } catch {
        // It holds until the page is closed.
      }
    },
  ]
}

/** Nothing moves under a hand: while somebody writes a line, or holds the mouse down. */
function useHands(): () => boolean {
  const isHeld = useRef(false)
  useEffect(() => {
    const listeners = new AbortController()
    const { signal } = listeners
    const set = (held: boolean) => () => {
      isHeld.current = held
    }
    window.addEventListener('pointerdown', set(true), { signal, capture: true })
    for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, set(false), { signal, capture: true })
    window.addEventListener('blur', set(false), { signal })
    return () => listeners.abort()
  }, [])
  return () => isHeld.current || (document.activeElement?.matches('textarea') ?? false)
}

/**
 * Calls `show` with the place of the music when it comes to another one. `place` is null while nothing plays.
 * What somebody chooses by hand stays until then.
 */
export function useFollow(isOn: boolean, place: () => number | null, show: (place: number) => void): void {
  const last = useRef<number | null>(null)
  const isBusy = useHands()
  useFrame(() => {
    const now = isOn ? place() : null
    if (now === null) last.current = null
    else if (now !== last.current && !isBusy()) {
      last.current = now
      show(now)
    }
  })
}
