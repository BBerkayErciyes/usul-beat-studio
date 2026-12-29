import type { Style } from "../api/beatApi.ts";
import { UnreachableError } from "../api/errors.ts";

/** demo.json, written by scripts/demo-assets.mjs and worker/tools/build_demo_assets.py. */
export type DemoData = {
  modelVersion: string;
  styles: Style[];
  /** Addresses are relative to the page. */
  python: { path: string; bytes: number };
  core: string;
};

export async function loadFrom(
  address: string,
  signal?: AbortSignal,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(new URL(address, document.baseURI), { signal });
  } catch (error) {
    // fetch reports a failed connection as TypeError. An aborted request stays what it is.
    throw error instanceof TypeError
      ? new UnreachableError(error.message)
      : error;
  }
  if (!response.ok) throw new UnreachableError(`HTTP ${response.status}`);
  return response;
}

/** Loads the file once. After a failure the next call tries again. */
export function demoData(): () => Promise<DemoData> {
  let loaded: Promise<DemoData> | undefined;
  return () =>
    (loaded ??= loadFrom("demo.json")
      .then((response) => response.json() as Promise<DemoData>)
      .catch((error: unknown) => {
        loaded = undefined;
        throw error;
      }));
}
