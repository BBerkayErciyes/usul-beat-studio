import { helpersFor } from './helpers.ts'
import type { FromWorker, MadeSong, ToWorker } from './protocol.ts'

export type LoadState = { phase: 'loading'; share: number } | { phase: 'ready' } | { phase: 'failed' }

/** `code` is a reason code of a failed job, see the texts. */
export class GeneratorError extends Error {
  override name = 'GeneratorError'
  readonly code: string

  constructor(code: string, reason: string) {
    super(reason)
    this.code = code
  }
}

/** How Python, numpy and WebAssembly say that the tab has no more memory, or that Python cannot go on. */
const BROKEN = /MemoryError|out of memory|fatally failed|RangeError|RuntimeError: (unreachable|memory|table)/i

type Files = { python: string; core: string; bytes: number }
/** The loop of a song, with the tempo and key that the seed chose. */
export type OnLoop = (loop: Uint8Array<ArrayBuffer>, bpm: number, key: string) => void
type Waiting = { onLoop: OnLoop; resolve: (song: MadeSong) => void; reject: (error: GeneratorError) => void }

/** The Python generator of the project in a web worker. It is loaded once, in the background. */
export class Generator {
  readonly #createWorker: () => Worker
  readonly #files: () => Promise<Files>
  readonly #listeners = new Set<() => void>()
  readonly #waiting = new Map<number, Waiting>()
  #state: LoadState = { phase: 'loading', share: 0 }
  #loaded: Promise<Worker> | undefined
  #lastId = 0

  constructor(
    files: () => Promise<Files>,
    createWorker = () => new Worker(new URL('./generator.worker.ts', import.meta.url), { type: 'module' }),
  ) {
    this.#files = files
    this.#createWorker = createWorker
  }

  get state(): LoadState {
    return this.#state
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Loads Python, again if it has failed before. */
  readonly load = (): Promise<unknown> => {
    this.#loaded ??= this.#start().catch((error: unknown) => {
      this.#loaded = undefined
      this.#change({ phase: 'failed' })
      throw new GeneratorError('INTERNAL_ERROR', String(error))
    })
    return this.#loaded
  }

  /** `onLoop` gets the loop of a song before the rest is ready. */
  async make(message: string, onLoop: OnLoop): Promise<MadeSong> {
    await this.load()
    const worker = await this.#loaded!
    const id = ++this.#lastId
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { onLoop, resolve, reject })
      worker.postMessage({ type: 'make', id, message } satisfies ToWorker)
    })
  }

  async #start(): Promise<Worker> {
    this.#change({ phase: 'loading', share: 0 })
    const files = await this.#files()
    const worker = this.#createWorker()
    return new Promise((resolve, reject) => {
      const fail = (reason: string) => {
        reject(new Error(reason))
        this.#end(worker, reason)
      }
      worker.onerror = (event) => fail(event.message)
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'progress') this.#change({ phase: 'loading', share: data.share })
        else if (data.type === 'failed') fail(data.reason)
        else if (data.type === 'ready') {
          this.#change({ phase: 'ready' })
          resolve(worker)
        } else if (data.type !== 'helped') this.#answer(worker, data)
      }
      worker.postMessage({ type: 'start', ...files, helpers: helpersFor(navigator) } satisfies ToWorker)
    })
  }

  /** What was asked gets an answer, and the next song starts a new worker with empty memory. */
  #end(worker: Worker, reason: string) {
    worker.terminate()
    this.#loaded = undefined
    this.#change({ phase: 'failed' })
    const waiting = [...this.#waiting.values()]
    this.#waiting.clear()
    for (const { reject } of waiting) reject(new GeneratorError('OUT_OF_MEMORY', reason))
  }

  #answer(worker: Worker, data: Extract<FromWorker, { type: 'loop' | 'made' | 'refused' }>) {
    if (data.type === 'refused' && BROKEN.test(data.reason)) return this.#end(worker, data.reason)
    const waiting = this.#waiting.get(data.id)
    if (data.type === 'loop') return waiting?.onLoop(data.loop, data.bpm, data.key)
    this.#waiting.delete(data.id)
    if (data.type === 'made') waiting?.resolve(data.song)
    else waiting?.reject(new GeneratorError('GENERATION_FAILED', data.reason))
  }

  #change(state: LoadState) {
    this.#state = state
    this.#listeners.forEach((listener) => listener())
  }
}
