import type { Job, Ratings } from '../api/beatApi.ts'
import { useRate, useRatings } from '../api/queries.ts'
import { useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { Notice } from './Notice.tsx'
import styles from './RateSong.module.css'

/** A thumb up or down. It is only collected, nothing changes in the songs. */
export function RateSong({ job, ratings }: { job: Job; ratings: Ratings }) {
  const t = useTexts()
  const stored = useRatings(ratings)
  const rate = useRate(ratings)
  const liked = stored.data?.find(({ jobId }) => jobId === job.id)?.liked
  const count = stored.data?.length ?? 0
  return (
    <div className={styles.rate}>
      <div className={styles.row} role="group" aria-label={t.rating}>
        <span aria-hidden="true">{t.rating}</span>
        {([true, false] as const).map((each) => (
          <button
            key={String(each)}
            type="button"
            className={liked === each ? 'button button-strong' : 'button'}
            aria-pressed={liked === each}
            disabled={!stored.data || rate.isPending}
            onClick={() => rate.mutate({ id: job.id, liked: liked === each ? null : each })}
          >
            <Thumb down={!each} /> {each ? t.like : t.dislike}
          </button>
        ))}
      </div>
      <p className="small-print">
        {t.ratingHint}{' '}
        {count > 0 && (
          <a className="link" href={ratings.exportUrl(stored.data ?? [])} download="ratings.json">
            {t.exportRatings(count)}
          </a>
        )}
      </p>
      {rate.error && <Notice message={messageOf(rate.error, t)} />}
    </div>
  )
}

function Thumb({ down }: { down: boolean }) {
  return (
    <svg className={styles.thumb} data-down={down} viewBox="0 0 20 20" aria-hidden="true">
      <path d="M2 9h3v9H2zM6.5 9 10 2c1.5 0 2.5 1 2.2 2.6L11.6 8H16c1.3 0 2.2 1.2 1.8 2.5l-1.9 6A2 2 0 0 1 14 18H6.5z" />
    </svg>
  )
}
