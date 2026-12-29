import type { Job, Style } from "../api/beatApi.ts";
import { useRecentJobs } from "../api/queries.ts";
import { useLanguage } from "../i18n/language.ts";
import { divided } from "../song/history.ts";
import styles from "./SongList.module.css";

type Props = {
  catalog: readonly Style[];
  openId: string | null;
  onOpen: (id: string) => void;
};

export function CurrentSong(props: Props) {
  const { t } = useLanguage();
  const { data } = useRecentJobs();
  const { current } = divided(data ?? []);
  return (
    <section className={styles.songs} aria-labelledby="current">
      <h2 id="current">{t.current}</h2>
      {data?.length === 0 && <p>{t.noCurrent}</p>}
      <Rows {...props} jobs={current} />
    </section>
  );
}

/** Closed at first, so that nobody takes it for a list of songs that are still there. */
export function History(props: Props) {
  const { t } = useLanguage();
  const { data } = useRecentJobs();
  const { earlier } = divided(data ?? []);
  if (earlier.length === 0) return null;
  return (
    <details className={`${styles.songs} ${styles.history}`}>
      <summary>{t.history}</summary>
      <p>{t.historyHint}</p>
      <Rows {...props} jobs={earlier} />
    </details>
  );
}

function Rows({
  jobs,
  catalog,
  openId,
  onOpen,
}: Props & { jobs: readonly Job[] }) {
  const { t, language } = useLanguage();
  const time = new Intl.DateTimeFormat(language, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const describe = (job: Job) =>
    [
      job.bpm && `${job.bpm} BPM`,
      job.key,
      `${t.seed.toLocaleLowerCase(language)} ${job.seed}`,
      job.length && t.lengths[job.length],
    ]
      .filter(Boolean)
      .join(", ");

  return (
    <ul>
      {jobs.map((job) => {
        const name =
          catalog.find((style) => style.id === job.styleId)?.name ??
          job.styleId ??
          job.usulId;
        const isOpen = job.id === openId;
        return (
          <li key={job.id} data-open={isOpen || undefined}>
            <button
              type="button"
              aria-current={isOpen || undefined}
              onClick={() => onOpen(job.id)}
            >
              <strong>
                <span className="visually-hidden">{t.open} </span>
                {name}
              </strong>
              <span> {describe(job)} </span>
              <span className={styles.detail}>
                {job.state === "COMPLETED"
                  ? time.format(new Date(job.createdAt))
                  : t.states[job.state]}
                {job.filesDeleted && `, ${t.onlySettings}`}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
