import { useEffect, useState } from 'react'
import type { Job, SongEditing } from '../api/beatApi.ts'
import { ApiError } from '../api/errors.ts'
import { EditorEngine, type Opened } from './engine.ts'

export type EngineLoad =
  | { phase: 'loading'; share: number }
  | { phase: 'open'; engine: EditorEngine; opened: Opened }
  | { phase: 'failed'; error: unknown }

/** Loads Python and opens the song in it. Everything ends with the page of the editor. */
export function useEngine(job: Job, editing: SongEditing, attempt: number): EngineLoad {
  const [load, setLoad] = useState<EngineLoad>({ phase: 'loading', share: 0 })
  useEffect(() => {
    let engine: EditorEngine | undefined
    let isWanted = true
    async function open() {
      const files = await editing.engine()
      // Another version would write other notes for the same seed.
      if (files.modelVersion !== job.modelVersion) throw new ApiError(409, { code: 'OTHER_VERSION' })
      const notes = job.parentId ? await editing.loadNotes(job.id) : null
      if (!isWanted) return
      const started = (engine = new EditorEngine(files))
      started.subscribe(() => {
        const { state } = started
        if (isWanted && state.phase === 'loading') setLoad({ phase: 'loading', share: state.share })
        if (isWanted && state.phase === 'failed') setLoad({ phase: 'failed', error: new Error('The engine has stopped') })
      })
      const opened = await started.open(job, notes)
      if (isWanted) setLoad({ phase: 'open', engine: started, opened })
    }
    open().catch((error: unknown) => {
      if (isWanted) setLoad({ phase: 'failed', error })
    })
    return () => {
      isWanted = false
      engine?.dispose()
      setLoad({ phase: 'loading', share: 0 })
    }
    // The song of a completed job never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.id, editing, attempt])
  return load
}
