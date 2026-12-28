import type { Job, Usul } from '../api/beatApi.ts'
import { useRecentJobs } from '../api/queries.ts'
import { useLanguage } from '../i18n/language.ts'
import styles from './RecentBeats.module.css'

type Props = {
  usuls: readonly Usul[]
  openId: string | null
  onOpen: (id: string) => void
  onReuse: (job: Job) => void
}

export function RecentBeats({ usuls, openId, onOpen, onReuse }: Props) {
  const { t, language } = useLanguage()
  const jobs = useRecentJobs()
  const time = new Intl.DateTimeFormat(language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

  return (
    <section className={styles.recent} aria-labelledby="recent">
      <h2 id="recent">{t.recent}</h2>
      {jobs.data?.length === 0 && <p>{t.noRecent}</p>}
      <ul>
        {jobs.data?.map((job) => {
          const meter = usuls.find((usul) => usul.id === job.usulId)?.meter ?? job.usulId
          const tempo = `${job.tempo.bpm} ${t.units[job.tempo.unit].toLocaleLowerCase(language)}`
          const seed = `${t.seed.toLocaleLowerCase(language)} ${job.seed}`
          const name = `${meter}, ${tempo}, ${seed}`
          const isOpen = job.id === openId
          return (
            <li key={job.id} data-open={isOpen || undefined}>
              <button
                type="button"
                className={styles.open}
                aria-current={isOpen || undefined}
                onClick={() => onOpen(job.id)}
              >
                <strong>
                  <span className="visually-hidden">{t.open} </span>
                  {meter}
                </strong>
                <span>
                  {' '}
                  {tempo}, {seed}{' '}
                </span>
                <span className={styles.detail}>
                  {job.parentId && `${t.edited}, `}
                  {job.state === 'COMPLETED' ? time.format(new Date(job.createdAt)) : t.states[job.state]}
                </span>
              </button>
              <button
                type="button"
                className="link"
                aria-label={t.reuseOf(name)}
                onClick={() => onReuse(job)}
              >
                {t.reuse}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
