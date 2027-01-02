import { fileName, fileUrl, isFinal, type FileType, type Job } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { useMakeStems } from '../api/queries.ts'
import { useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { Notice } from './Notice.tsx'
import styles from './SongSummary.module.css'

const TYPES: readonly FileType[] = ['wav', 'loop', 'midi', 'stems']

/** The files of a song, as far as they are there. */
export function Downloads({ job }: { job: Job }) {
  const t = useTexts()
  const { makeStems } = useApi()
  const hasLoop = fileUrl(job, 'loop') !== undefined
  const files = TYPES.flatMap((type) => {
    const url = fileUrl(job, type)
    if (!url) return []
    const label = type === 'wav' && !hasLoop ? (job.length === 'loop' ? t.loopWav : t.beatWav) : t.files[type as 'wav']
    return [{ type, url, label }]
  })
  return (
    <div>
      <h2>{t.download}</h2>
      <ul className={styles.row}>
        {files.map((file) => (
          <li key={file.type}>
            <a className="button" href={file.url} download={fileName(job, file.type)}>
              {file.label}
            </a>
          </li>
        ))}
        {makeStems && isFinal(job) && job.styleId && !fileUrl(job, 'stems') && (
          <li>
            <MakeStems job={job} makeStems={makeStems} />
          </li>
        )}
      </ul>
    </div>
  )
}

/** Stems take a while and many megabytes, so they are made only for those who want them. */
function MakeStems({ job, makeStems }: { job: Job; makeStems: (id: string) => Promise<Job> }) {
  const t = useTexts()
  const ask = useMakeStems(makeStems)
  const isMaking = job.stems === 'MAKING' || ask.isPending
  return (
    <>
      <button type="button" className="button" disabled={isMaking} onClick={() => ask.mutate(job.id)}>
        {isMaking ? t.makingStems : t.makeStems}
      </button>
      {ask.error ? (
        <Notice message={messageOf(ask.error, t)} />
      ) : (
        job.stems === 'FAILED' && !isMaking && <Notice message={t.stemsFailed} />
      )}
    </>
  )
}
