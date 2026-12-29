import { useEffect, useState } from "react";
import type { Job } from "../api/beatApi.ts";
import { useTexts } from "../i18n/language.ts";
import styles from "./Progress.module.css";

const STEPS = ["QUEUED", "GENERATING", "RENDERING"] as const;
// A song of some minutes takes a while to render.
const SLOW_SECONDS = { queued: 30, working: 180 };

/** Where an unfinished job is. */
export function Progress({ job, connected }: { job: Job; connected: boolean }) {
  const t = useTexts();
  const current = STEPS.findIndex((step) => step === job.state);
  return (
    <div className={styles.progress}>
      <p role="status" className={styles.now}>
        {job.artifacts.length > 0 ? t.previewReady : t.states[job.state]}
      </p>
      <ol aria-hidden="true">
        {STEPS.map((step, index) => (
          <li
            key={step}
            data-done={index < current || undefined}
            data-now={index === current || undefined}
          />
        ))}
      </ol>
      {job.attempt > 1 && <p>{t.attempt(job.attempt)}</p>}
      {connected ? (
        <SlowHint key={`${job.state}${job.attempt}`} job={job} />
      ) : (
        <p>{t.reconnecting}</p>
      )}
    </div>
  );
}

/** Appears when nothing has changed for a while. */
function SlowHint({ job }: { job: Job }) {
  const t = useTexts();
  const [isSlow, setSlow] = useState(false);
  const seconds =
    job.state === "QUEUED" ? SLOW_SECONDS.queued : SLOW_SECONDS.working;
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), seconds * 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  return isSlow && <p role="status">{t.slow}</p>;
}
