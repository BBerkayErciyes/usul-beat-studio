import { isFinal, type Job, type JobListener } from "./beatApi.ts";
import { isTemporary } from "./errors.ts";

const RETRY_SECONDS = [1, 2, 4, 8, 15];
const CLOSED = 2; // EventSource.CLOSED

type Options = {
  /** Asks for the job once. Used after the stream has broken, because EventSource hides the reason. */
  getJob: (signal: AbortSignal) => Promise<Job>;
  openStream: () => EventSource;
};

/**
 * Follows a job with Server-Sent Events. Only versions higher than the last one are reported, so an event that
 * comes twice, or a slow answer to a GET, changes nothing.
 */
export function followJob(
  { getJob, openStream }: Options,
  listener: JobListener,
): () => void {
  const requests = new AbortController();
  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastVersion = -1;
  let failures = 0;
  let stopped = false;

  function stop() {
    stopped = true;
    source?.close();
    clearTimeout(timer);
    requests.abort();
  }

  function receive(job: Job) {
    if (stopped || job.version <= lastVersion) return;
    lastVersion = job.version;
    // The server ends the stream after the final state, and EventSource would connect again.
    if (isFinal(job)) stop();
    listener.onJob(job);
  }

  function open() {
    const stream = openStream();
    source = stream;
    stream.addEventListener("state", (event) =>
      receive(JSON.parse(event.data) as Job),
    );
    stream.onopen = () => {
      failures = 0;
      listener.onConnection(true);
    };
    stream.onerror = () => {
      if (stopped) return;
      listener.onConnection(false);
      // After a lost connection EventSource connects again by itself. After an HTTP error it gives up.
      if (stream.readyState === CLOSED) retryLater();
    };
  }

  function retryLater() {
    const seconds = RETRY_SECONDS[Math.min(failures, RETRY_SECONDS.length - 1)];
    failures += 1;
    timer = setTimeout(retry, seconds * 1000);
  }

  async function retry() {
    try {
      receive(await getJob(requests.signal));
      if (!stopped) open();
    } catch (error) {
      if (stopped) return;
      if (isTemporary(error)) return retryLater();
      stop();
      listener.onError(error);
    }
  }

  open();
  return stop;
}
