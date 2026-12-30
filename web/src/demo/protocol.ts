/** Messages between the page and generator.worker.ts. */
export type ToWorker =
  /** `helpers`: how many workers it may start. A helper does nothing but help. */
  | { type: 'start'; python: string; core: string; bytes: number; helpers: number; isHelper?: boolean }
  | { type: 'make'; id: number; message: string }
  /** Pickled, from Python to Python. */
  | { type: 'help'; id: number; task: Uint8Array<ArrayBuffer> }

export type MadeSong = {
  midi: Uint8Array<ArrayBuffer>
  wav: Uint8Array<ArrayBuffer>
  /** The loop next to a song. */
  loop: Uint8Array<ArrayBuffer> | null
  /** beat.json */
  file: string
  bpm: number
  key: string
}

export type FromWorker =
  | { type: 'progress'; share: number }
  | { type: 'ready' }
  | { type: 'failed'; reason: string }
  /** The loop of a song, while the song is still being rendered. */
  | { type: 'loop'; id: number; loop: Uint8Array<ArrayBuffer>; bpm: number; key: string }
  | { type: 'made'; id: number; song: MadeSong }
  | { type: 'refused'; id: number; reason: string }
  | { type: 'helped'; id: number; result: Uint8Array<ArrayBuffer> }
