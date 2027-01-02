import { useSyncExternalStore } from 'react'
import type { Job, SongLibrary } from '../api/beatApi.ts'
import { useSavedSongs, useSaveSong } from '../api/queries.ts'
import { useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { typedWords } from '../lyrics/words.ts'
import { Notice } from './Notice.tsx'

/** Keeps a completed song. Without this its files go when the next one is ready. */
export function SaveSong({ job, library }: { job: Job; library: SongLibrary }) {
  const t = useTexts()
  const save = useSaveSong(library)
  const hasSong = useSavedSongs(library).data?.some((song) => song.jobId === job.id) ?? false
  const hasWords = useSyncExternalStore(typedWords.subscribe, () => typedWords.unsaved(job.id) !== undefined)
  const isSaved = hasSong && !hasWords
  return (
    <div>
      <button
        type="button"
        className={isSaved ? 'button' : 'button button-strong'}
        disabled={isSaved || save.isPending}
        onClick={() => save.mutate(job)}
      >
        {isSaved ? t.isSaved : save.isPending ? t.saving : hasSong ? t.lyrics.save : hasWords ? t.lyrics.saveBoth : t.save}
      </button>
      {!hasSong && <p className="small-print">{t.saveHint}</p>}
      {save.error && <Notice message={messageOf(save.error, t)} />}
    </div>
  )
}
