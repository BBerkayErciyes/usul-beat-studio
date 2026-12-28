/** Messages between the page and generator.worker.ts. */
export type ToWorker =
  | { type: 'start'; python: string; core: string; bytes: number }
  | { type: 'make'; id: number; message: string; kit: string }

export type FromWorker =
  | { type: 'progress'; share: number }
  | { type: 'ready' }
  | { type: 'failed'; reason: string }
  | { type: 'made'; id: number; midi: Uint8Array<ArrayBuffer>; file: string }
  | { type: 'refused'; id: number; code: 'INVALID_REQUEST' | 'GENERATION_FAILED'; reason: string }
