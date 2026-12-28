import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { Kit } from '../../audio/kit.ts'
import { renderPreview, TakeBuffers, type Preview, type Timing } from '../../audio/preview.ts'
import type { Edit } from '../../beat/edit.ts'
import type { Stroke } from '../../beat/pattern.ts'
import type { MixPreset } from '../../beat/preset.ts'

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

/**
 * Renders the loop again after every change. The result stays the last one that worked. `pause` is the time in
 * milliseconds before each render, so that quick hits do not make one each.
 */
export function usePreview(
  edit: Edit,
  kit: Kit | undefined,
  timing: Timing,
  preset: MixPreset | null,
  solo: ReadonlySet<Stroke>,
  pause: number,
): { preview: Preview | null; takes: TakeBuffers | null; error: unknown } {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<unknown>(null)
  const takes = useMemo(() => (kit ? new TakeBuffers(kit) : null), [kit])
  const queue = useRef<ReturnType<typeof latestOnly>>(null)
  const readPause = useEffectEvent(() => pause)

  useEffect(() => {
    if (!kit || !takes) return
    queue.current ??= latestOnly()
    queue.current(async () => {
      try {
        const wait = readPause()
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
        setPreview(await renderPreview(edit, kit, takes, timing, preset, solo))
        setError(null)
      } catch (reason) {
        setError(reason)
      }
    })
  }, [edit, kit, takes, timing, preset, solo])

  return { preview, takes, error }
}
