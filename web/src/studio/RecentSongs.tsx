import type { Job, Style } from '../api/beatApi.ts'
import { useRecentJobs } from '../api/queries.ts'
import { useLanguage } from '../i18n/language.ts'
import styles from './RecentSongs.module.css'

type Props = { catalog: readonly Style[]; openId: string | null; onOpen: (id: string) => void }

export function RecentSongs({ catalog, openId, onOpen }: Props) {
  const { t, language } = useLanguage()
  const jobs = useRecentJobs()
  const time = new Intl.DateTimeFormat(language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const describe = (job: Job) =>
    [job.bpm && `${job.bpm} BPM`, job.key, `${t.seed.toLocaleLowerCase(language)} ${job.seed}`, job.length && t.lengths[job.length]]
      .filter(Boolean)
      .join(', ')

  return (
    <section className={styles.recent} aria-labelledby="recent">
      <h2 id="recent">{t.recent}</h2>
      {jobs.data?.length === 0 && <p>{t.noRecent}</p>}
      <ul>
        {jobs.data?.map((job) => {
          const name = catalog.find((style) => style.id === job.styleId)?.name ?? job.styleId ?? job.usulId
          const isOpen = job.id === openId
          return (
            <li key={job.id} data-open={isOpen || undefined}>
              <button type="button" aria-current={isOpen || undefined} onClick={() => onOpen(job.id)}>
                <strong>
                  <span className="visually-hidden">{t.open} </span>
                  {name}
                </strong>
                <span> {describe(job)} </span>
                <span className={styles.detail}>
                  {job.state === 'COMPLETED' ? time.format(new Date(job.createdAt)) : t.states[job.state]}
                  {job.filesDeleted && `, ${t.onlySettings}`}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
