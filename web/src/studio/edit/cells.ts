import type { Cell } from '../../beat/cursor.ts'
import type { Stroke } from '../../beat/pattern.ts'

/** Reads the cell of a button in the grid. */
export function cellOf(target: EventTarget | null): Cell | null {
  const button = target instanceof Element ? target.closest<HTMLElement>('[data-cell]') : null
  if (!button) return null
  return { stroke: button.dataset.cell as Stroke, gridTick: Number(button.dataset.gridTick) }
}

export function findCell(root: ParentNode, { stroke, gridTick }: Cell): HTMLElement | null {
  return root.querySelector(`[data-cell="${stroke}"][data-grid-tick="${gridTick}"]`)
}
