import { useEffect, useEffectEvent } from 'react'
import type { Direction } from '../../beat/cursor.ts'
import type { Strength } from '../../beat/edit.ts'
import type { Stroke } from '../../beat/pattern.ts'
import { COMMAND_KEYS, strokeOf, type KeyMap } from '../../settings/playing.ts'

type Actions = {
  keys: KeyMap
  /** Then the arrows move the cursor from everywhere on the page. */
  stepMode: boolean
  onUndo: () => void
  onRedo: () => void
  onMove: (direction: Direction) => void
  onStrength: (strength: Strength) => void
  onStroke: (stroke: Stroke, strong: boolean, timeStamp: number) => void
  onRecord: () => void
  onStepMode: () => void
  onEscape: () => void
}

const ARROWS: Record<string, Direction> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
}
const DIGITS: Record<string, Strength> = {
  [COMMAND_KEYS.soft]: 'soft',
  [COMMAND_KEYS.normal]: 'normal',
  [COMMAND_KEYS.strong]: 'strong',
}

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
    const stroke = strokeOf(actions.keys, event.code)
    if (stroke) {
      event.preventDefault()
      if (!event.repeat) actions.onStroke(stroke, event.shiftKey, event.timeStamp)
      return
    }
    if (event.code === 'Escape') return actions.onEscape()
    if (event.code === COMMAND_KEYS.record || event.code === COMMAND_KEYS.step) {
      if (event.repeat) return
      if (event.code === COMMAND_KEYS.record) actions.onRecord()
      else actions.onStepMode()
      return
    }
    const element = event.target instanceof Element ? event.target : null
    // A slider and a pair of radio buttons use the arrows themselves.
    if (!element?.matches('[data-cell]') && (!actions.stepMode || element?.matches('input'))) return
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
