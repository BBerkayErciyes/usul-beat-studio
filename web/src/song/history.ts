import { isFinal, type Job } from "../api/beatApi.ts";

/** The newest song and what is still being made. The rest is history: an unsaved song has no sound any more. */
export function divided(jobs: readonly Job[]): {
  current: Job[];
  earlier: Job[];
} {
  const isCurrent = (job: Job, place: number) => place === 0 || !isFinal(job);
  return {
    current: jobs.filter(isCurrent),
    earlier: jobs.filter((job, place) => !isCurrent(job, place)),
  };
}
