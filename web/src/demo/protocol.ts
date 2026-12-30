/** Messages between the page and generator.worker.ts. */
export type ToWorker =
  | { type: 'start'; python: string; core: string; bytes: number }
  | { type: 'make'; id: number; message: string }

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
