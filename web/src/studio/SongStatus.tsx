import { isFinal, type Job, type SongEditing } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { useMakeEdit } from '../api/queries.ts'
import { useTexts } from '../i18n/language.ts'
import { failureOf, messageOf } from '../i18n/messages.ts'
import { wasSilenced } from '../song/form.ts'
import { Notice } from './Notice.tsx'
import { openBeat } from './place.ts'
import { Progress } from './Progress.tsx'

type Props = {
  job: Job
  connected: boolean
  busy: boolean
  /** Makes the song of a failed job again. */
  onAgain: (job: Job, sameSeed: boolean) => void
}

/** How far the song is, or why it has no sound. Nothing when all is well. */
export function SongStatus({ job, connected, busy, onAgain }: Props) {
  const t = useTexts()
  const { editor } = useApi()
  const failure = job.state === 'FAILED' ? failureOf(job, t) : null
  return (
    <>
      {failure && (
        <Notice message={failure}>
          {job.parentId && editor ? (
            <EditAgain id={job.id} from={job.parentId} editor={editor} text={t.tryAgain} />
          ) : (
            job.styleId && (
              <button type="button" className="button" disabled={busy} onClick={() => onAgain(job, failure.sameSeed)}>
                {wasSilenced(job) ? t.againOnAuto : t.tryAgain}
              </button>
            )
          )}
        </Notice>
      )}
      {job.filesDeleted && (
        <Notice message={t.filesDeleted}>
          {job.parentId && editor ? (
            <EditAgain id={job.id} from={job.id} editor={editor} text={t.makeAgain} />
          ) : (
            <button type="button" className="button" disabled={busy} onClick={() => onAgain(job, true)}>
              {t.makeAgain}
            </button>
          )}
        </Notice>
      )}
      {!isFinal(job) && <Progress job={job} connected={connected} />}
    </>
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
