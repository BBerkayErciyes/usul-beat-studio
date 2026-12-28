import { useEffect, useEffectEvent } from 'react'
import type { Direction } from '../../beat/cursor.ts'
import type { Strength } from '../../beat/edit.ts'

type Actions = {
  onUndo: () => void
  onRedo: () => void
  onMove: (direction: Direction) => void
  onStrength: (strength: Strength) => void
}

const ARROWS: Record<string, Direction> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
}
const DIGITS: Record<string, Strength> = { Digit1: 'soft', Digit2: 'normal', Digit3: 'strong' }

/** Whether a key press belongs to the focused element, because a person types there. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.matches('textarea, select, input:not([type=range], [type=radio], [type=checkbox])'))
  )
}

/** Shortcuts of the edit view. None of them works while a dialog is open. */
export function useEditKeys(actions: Actions): void {
  const down = useEffectEvent((event: KeyboardEvent) => {
    if (isTyping(event.target) || document.querySelector('dialog[open]')) return
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      // By the letter, because these two are known by it and not by their place.
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      event.preventDefault()
      if (key === 'y' || event.shiftKey) actions.onRedo()
      else actions.onUndo()
      return
    }
    if (event.altKey) return
    const inGrid = event.target instanceof Element && event.target.matches('[data-cell]')
    if (!inGrid) return
    const direction = ARROWS[event.code]
    const strength = DIGITS[event.code]
    if (!direction && !strength) return
    event.preventDefault()
    if (direction) actions.onMove(direction)
    else if (!event.repeat) actions.onStrength(strength)
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => down(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}
