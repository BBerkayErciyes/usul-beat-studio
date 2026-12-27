import { useEffect, useEffectEvent } from 'react'

/** Whether the focused element needs the space key for itself. */
export function needsSpace(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target.matches('textarea, select')) return true
  if (target.matches('input:not([type=range], [type=radio], [type=checkbox])')) return true
  // A control that was reached with the keyboard keeps its key. After a mouse click, space means play again.
  return target.matches('button, summary, input:not([type=range])') && target.matches(':focus-visible')
}

export function useSpaceKey(action: () => void): void {
  const act = useEffectEvent(action)
  useEffect(() => {
    let used = false
    const down = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.ctrlKey || event.metaKey || event.altKey) return
      if (needsSpace(event.target)) return
      event.preventDefault()
      used = true
      if (!event.repeat) act()
    }
    // A button is clicked when the key goes up.
    const up = (event: KeyboardEvent) => {
      if (event.code === 'Space' && used) event.preventDefault()
      used = false
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])
}
