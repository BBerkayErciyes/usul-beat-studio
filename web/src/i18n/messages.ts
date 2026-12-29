import { ApiError, UnreachableError } from "../api/errors.ts";
import type { Job } from "../api/beatApi.ts";
import { DecodeError } from "../audio/player.ts";
import type { Texts } from "./en.ts";

export type Message = { title: string; text: string; code?: string };

/** What a person reads when a request or a file fails. */
export function messageOf(error: unknown, t: Texts): Message {
  if (error instanceof UnreachableError) return t.unreachable;
  if (error instanceof DecodeError) return t.decodeFailed;
  if (error instanceof ApiError) {
    return {
      ...(t.problems[error.code] ?? t.unknownProblem),
      code: error.code,
    };
  }
  return t.unknownProblem;
}

/** These come from outside the song, so the same seed can work the next time. */
const SAME_SEED_CAN_WORK = new Set([
  "STORAGE_FAILED",
  "TIMED_OUT",
  "INTERNAL_ERROR",
  "INVALID_REQUEST",
  "MESSAGE_REJECTED",
]);

/** What a person reads about a failed job, and whether the next try should use the same seed. */
export function failureOf(job: Job, t: Texts): Message & { sameSeed: boolean } {
  const code = job.error?.code ?? "INTERNAL_ERROR";
  const text = t.failures[code] ?? t.failures.INTERNAL_ERROR;
  return {
    ...text,
    code,
    sameSeed: SAME_SEED_CAN_WORK.has(code) || !(code in t.failures),
  };
}
