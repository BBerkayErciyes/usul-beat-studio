import { useEffect, useMemo, useRef, useState } from 'react'
import type { Kit } from '../../audio/kit.ts'
import { renderPreview, TakeBuffers, type Preview, type Timing } from '../../audio/preview.ts'
import type { Edit } from '../../beat/edit.ts'
import type { Stroke } from '../../beat/pattern.ts'

/** Runs one task at a time. Of the ones that come in meanwhile, only the last is kept. */
export function latestOnly(): (task: () => Promise<void>) => void {
  let waiting: (() => Promise<void>) | null = null
  let busy = false
  return function run(task) {
    if (busy) {
      waiting = task
      return
    }
    busy = true
    void task().finally(() => {
      busy = false
      const next = waiting
      waiting = null
      if (next) run(next)
    })
  }
}

/** Renders the loop again after every change. The result stays the last one that worked. */
export function usePreview(
  edit: Edit,
  kit: Kit | undefined,
  timing: Timing,
  solo: ReadonlySet<Stroke>,
): { preview: Preview | null; takes: TakeBuffers | null; error: unknown } {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<unknown>(null)
  const takes = useMemo(() => (kit ? new TakeBuffers(kit) : null), [kit])
  const queue = useRef<ReturnType<typeof latestOnly>>(null)

  useEffect(() => {
    if (!kit || !takes) return
    queue.current ??= latestOnly()
    queue.current(async () => {
      try {
        setPreview(await renderPreview(edit, kit, takes, timing, solo))
        setError(null)
      } catch (reason) {
        setError(reason)
      }
    })
  }, [edit, kit, takes, timing, solo])

  return { preview, takes, error }
}
