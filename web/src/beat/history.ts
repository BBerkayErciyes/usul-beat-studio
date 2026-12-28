import { isSameEdit, type Edit } from './edit.ts'

/** Undo and redo. `tag` names the last change, so that changes of the same kind can become one step. */
export type History = {
  original: Edit
  past: readonly Edit[]
  present: Edit
  future: readonly Edit[]
  tag: string | null
}

export type HistoryAction =
  /** With the tag of the change before, both are one step: a moved slider or a recording. */
  { type: 'change'; edit: Edit | ((present: Edit) => Edit); tag?: string } | { type: 'undo' } | { type: 'redo' }

const MAX_STEPS = 200

export function startHistory(original: Edit): History {
  return { original, past: [], present: original, future: [], tag: null }
}

export function changeHistory(history: History, action: HistoryAction): History {
  const { past, present, future } = history
  switch (action.type) {
    case 'change': {
      const { tag = null } = action
      const edit = typeof action.edit === 'function' ? action.edit(present) : action.edit
      if (edit === present) return history
      const isSameStep = tag !== null && tag === history.tag
      return {
        ...history,
        past: isSameStep ? past : [...past, present].slice(-MAX_STEPS),
        present: edit,
        future: [],
        tag,
      }
    }
    case 'undo':
      if (past.length === 0) return history
      return { ...history, past: past.slice(0, -1), present: past.at(-1)!, future: [present, ...future], tag: null }
    case 'redo':
      if (future.length === 0) return history
      return { ...history, past: [...past, present], present: future[0], future: future.slice(1), tag: null }
  }
}

export function isChanged({ original, present }: History): boolean {
  return !isSameEdit(original, present)
}
