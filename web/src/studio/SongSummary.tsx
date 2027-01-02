import type { ReactNode } from 'react'
import { fileUrl, type Job } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { useSongInfo } from '../api/queries.ts'
import { useTexts } from '../i18n/language.ts'
import { OFF, RHYTHM } from '../song/form.ts'
import { Downloads } from './Downloads.tsx'
import { openTab } from './place.ts'
import { RateSong } from './RateSong.tsx'
import { SaveSong } from './SaveSong.tsx'
import styles from './SongSummary.module.css'

type Props = {
  job: Job
  name: string
  /** What went wrong with the last request, and how far the song is. */
  children: ReactNode
  /** Missing when the song has no settings that can be used. */
  onReuse: (() => void) | undefined
}

/** What the open song is, and everything that is done with it as a whole. */
export function SongSummary({ job, name, children, onReuse }: Props) {
  const t = useTexts()
  const { editor, library, ratings } = useApi()
  const isDone = job.state === 'COMPLETED' && Boolean(job.styleId)
  const hasSound = Boolean(fileUrl(job, 'wav') ?? fileUrl(job, 'loop'))
  return (
    <>
      <header>
        <h1>{name}</h1>
        <Facts job={job} />
        {job.usulId && <p>{t.earlierBeat}</p>}
      </header>
      {children}
      {(isDone || (hasSound && job.styleId)) && (
        <div className={styles.row}>
          {library && isDone && !job.filesDeleted && <SaveSong job={job} library={library} />}
          {editor && isDone && (
            <button type="button" className="button" onClick={() => openTab('edit')}>
              {t.edit}
            </button>
          )}
          {hasSound && (
            <button type="button" className="button" onClick={() => openTab('words')}>
              {t.tabs.words}
            </button>
          )}
        </div>
      )}
      {job.artifacts.length > 0 && <Downloads job={job} />}
      {ratings && isDone && !job.parentId && <RateSong job={job} ratings={ratings} />}
      {onReuse && (
        <p>
          <button type="button" className="link" onClick={onReuse}>
            {t.reuse}
          </button>
        </p>
      )}
    </>
  )
}

/** Tempo, key, seed and length, as far as they are known. The mode is in beat.json. */
function Facts({ job }: { job: Job }) {
  const t = useTexts()
  const mode = useSongInfo(job).data?.mode
  const key = job.key && (mode ? `${job.key} ${t.modes[mode] ?? mode}` : job.key)
  const facts = [
    job.bpm && `${job.bpm} BPM`,
    key,
    `${t.seed.toLocaleLowerCase()} ${job.seed}`,
    job.length && t.lengths[job.length],
    job.parentId && t.edited,
  ].filter(Boolean)
  const layers = Object.entries(job.layers).map(
    ([layer, sound]) =>
      `${t.layerNames[layer] ?? layer}: ${sound === OFF ? t.off : ((layer === RHYTHM ? t.rhythmNames : t.soundNames)[sound] ?? sound)}`,
  )
  return (
    <>
      <p className={styles.facts}>{facts.join(' · ')}</p>
      {layers.length > 0 && <p>{layers.join(', ')}</p>}
    </>
  )
}
