import type { components } from "./schema.ts";

type Problem = components["schemas"]["Problem"];

/** No answer from the backend itself: no connection, or an error page of a proxy. */
export class UnreachableError extends Error {
  override name = "UnreachableError";
}

/** The backend answered with a problem. */
export class ApiError extends Error {
  override name = "ApiError";
  readonly status: number;
  readonly code: string;
  readonly fields: readonly string[];

  constructor(status: number, problem: Partial<Problem>) {
    super(problem.detail ?? `HTTP ${status}`);
    this.status = status;
    this.code = problem.code ?? "ERROR";
    this.fields = problem.errors?.map((error) => error.field) ?? [];
  }
}

export function toError(status: number, body: unknown): Error {
  if (typeof body === "object" && body !== null && "code" in body) {
    return new ApiError(status, body as Problem);
  }
  return status >= 500
    ? new UnreachableError(`HTTP ${status}`)
    : new ApiError(status, {});
}

/** The same request can work later without any change. */
export function isTemporary(error: unknown): boolean {
  return (
    error instanceof UnreachableError ||
    (error instanceof ApiError && error.status >= 500)
  );
}
