import { useState, type ReactNode } from 'react'
import { isFinal, type Job, type SongEditing, type Style } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { useJob, useMakeEdit, useRetry, useSongInfo } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { SongEditor } from '../editor/SongEditor.tsx'
import { useTexts } from '../i18n/language.ts'
import { failureOf, messageOf } from '../i18n/messages.ts'
import { OFF, RHYTHM, wasSilenced, type Form } from '../song/form.ts'
import { Notice } from './Notice.tsx'
import { openBeat } from './place.ts'
import { Progress } from './Progress.tsx'
import { RateSong } from './RateSong.tsx'
import { SaveSong } from './SaveSong.tsx'
import { SongPlayer, Volume } from './SongPlayer.tsx'
import styles from './SongView.module.css'

type Props = {
  id: string
  catalog: readonly Style[]
  player: Player
  volume: number
  onVolume: (volume: number) => void
  /** What went wrong with the last request. */
  notice: ReactNode
  busy: boolean
  /** Makes the song of a failed job again. */
  onAgain: (job: Job, sameSeed: boolean) => void
  onReuse: (form: Form) => void
  formOf: (job: Job) => Form | null
}

export function SongView({ id, catalog, notice, onAgain, onReuse, formOf, busy, ...sound }: Props) {
  const t = useTexts()
  const retry = useRetry()
  const { editor, library, ratings } = useApi()
  const job = useJob(id)
  const [isEditing, setEditing] = useState(false)

  if (!job.data) {
    return (
      <section className={styles.view}>
        {job.failureReason ? (
          <Notice message={messageOf(job.failureReason, t)}>
            <button type="button" className="button" onClick={() => retry(['job', id])}>
              {t.tryAgain}
            </button>
          </Notice>
        ) : (
          <p role="status">{t.loading}</p>
        )}
      </section>
    )
  }

  const current = job.data
  const style = catalog.find((each) => each.id === current.styleId)
  const failure = current.state === 'FAILED' ? failureOf(current, t) : null
  const form = formOf(current)

  return (
    <section className={styles.view} aria-labelledby="song">
      <header>
        <h1 id="song">{style?.name ?? current.styleId ?? current.usulId}</h1>
        <Facts job={current} />
        {current.usulId && <p>{t.earlierBeat}</p>}
      </header>
      {notice}
      {failure ? (
        <Notice message={failure}>
          {current.parentId && editor ? (
            <EditAgain id={id} from={current.parentId} editor={editor} text={t.tryAgain} />
          ) : (
            current.styleId && (
              <button type="button" className="button" disabled={busy} onClick={() => onAgain(current, failure.sameSeed)}>
                {wasSilenced(current) ? t.againOnAuto : t.tryAgain}
              </button>
            )
          )}
        </Notice>
      ) : null}
      {current.filesDeleted && (
        <Notice message={t.filesDeleted}>
          {current.parentId && editor ? (
            <EditAgain id={id} from={id} editor={editor} text={t.makeAgain} />
          ) : (
            <button type="button" className="button" disabled={busy} onClick={() => onAgain(current, true)}>
              {t.makeAgain}
            </button>
          )}
        </Notice>
      )}
      {!isFinal(current) && <Progress job={current} connected={job.connected} />}
      {/* The same element before and after the end, so that a playing loop goes on. */}
      {current.artifacts.length > 0 && !isEditing && <SongPlayer job={current} {...sound} />}
      {editor && isEditing && (
        <SongEditor
          job={current}
          editing={editor}
          player={sound.player}
          volume={<Volume volume={sound.volume} onVolume={sound.onVolume} />}
          onClose={() => setEditing(false)}
          onSaved={openBeat}
        />
      )}
      {editor && !isEditing && current.state === 'COMPLETED' && current.styleId && (
        <div>
          <button type="button" className="button" onClick={() => setEditing(true)}>
            {t.edit}
          </button>
          <p className="small-print">{t.editHint}</p>
        </div>
      )}
      {ratings && !isEditing && current.state === 'COMPLETED' && current.styleId && !current.parentId && <RateSong job={current} ratings={ratings} />}
      {library && !isEditing && current.state === 'COMPLETED' && current.styleId && !current.filesDeleted && (
        <SaveSong job={current} library={library} />
      )}
      {form && (
        <p>
          <button type="button" className="link" onClick={() => onReuse(form)}>
            {t.reuse}
          </button>
        </p>
      )}
    </section>
  )
}

/** Makes the files of an edited song again, or tries once more. Its settings would give the song before the edit. */
function EditAgain({ id, from, editor, text }: { id: string; from: string; editor: SongEditing; text: string }) {
  const t = useTexts()
  const make = useMakeEdit(editor, openBeat)
  return (
    <>
      <button
        type="button"
        className="button"
        disabled={make.isPending}
        onClick={() => make.mutate({ id: from, song: () => editor.loadNotes(id), key: crypto.randomUUID() })}
      >
        {text}
      </button>
      {make.error && <Notice message={messageOf(make.error, t)} />}
    </>
  )
}

/** Tempo, key, seed and length, as far as they are known. */
function Facts({ job }: { job: Job }) {
  return job.state === 'COMPLETED' && job.styleId ? <CompletedFacts job={job} /> : <FactList job={job} />
}

/** The mode is in beat.json. */
function CompletedFacts({ job }: { job: Job }) {
  return <FactList job={job} mode={useSongInfo(job).data?.mode} />
}

function FactList({ job, mode }: { job: Job; mode?: string }) {
  const t = useTexts()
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
