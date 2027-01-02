import type { Job } from '../api/beatApi.ts'
import type { PythonFiles } from '../python/load.ts'
import type { Ask, FromEditor, ToEditor } from './protocol.ts'
import type { Gains, Roll, Song } from './song.ts'

export type LayerRow = Readonly<{ track: string; layer: string; sound: string }>
export type Opened = {
  song: Song
  generated: Song
  scale: readonly number[]
  rolls: readonly Roll[]
  /** For each part, what can play in it beside drums and 808. */
  layers: readonly (readonly LayerRow[])[]
}
export type EngineState = { phase: 'loading'; share: number } | { phase: 'ready' } | { phase: 'failed' }

type Waiting = { ask: Ask; isUrgent: boolean; resolve: (answer: never) => void; reject: (error: Error) => void }
type Answer = string | boolean | Float32Array<ArrayBuffer>

/** Another question of the same kind has made this one useless. */
export class Outdated extends Error {
  override name = 'Outdated'
}

/** The Python engine in a web worker, for one song. It does one thing at a time: first what is heard next, then the rest. */
export class EditorEngine {
  readonly #worker: Worker
  readonly #listeners = new Set<() => void>()
  #state: EngineState = { phase: 'loading', share: 0 }
  #queue: Waiting[] = []
  #running: Waiting | undefined
  #lastId = 0
  #wish = 0
  /** Between two instruments of a part nothing that can wait slips in. */
  #isPreparing = false

  constructor(
    files: PythonFiles,
    createWorker = () => new Worker(new URL('./editor.worker.ts', import.meta.url), { type: 'module' }),
  ) {
    this.#worker = createWorker()
    this.#worker.onerror = (event) => this.#fail(event.message)
    this.#worker.onmessage = ({ data }: MessageEvent<FromEditor>) => this.#take(data)
    this.#send({ type: 'start', files })
  }

  get state(): EngineState {
    return this.#state
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** The notes of a finished song. `song` has them already when it was edited before. */
  async open(job: Job, song: Song | null): Promise<Opened> {
    const { styleId, bpm, key, length, seed, layers } = job
    const payload = JSON.stringify({ styleId, bpm, key, length, seed, layers, ...(song && { song }) })
    return JSON.parse(await this.#ask<string>({ method: 'open', payload })) as Opened
  }

  /** The levels of the opened song and of its loop. */
  async gains(): Promise<[Gains, Gains | null]> {
    return JSON.parse(await this.#ask<string>({ method: 'gains' })) as [Gains, Gains | null]
  }

  /**
   * A part as a loop. Only the last wish counts, the ones before end with `Outdated`. A long part takes many seconds,
   * so its instruments are asked for one by one: a new wish waits for one of them at most, and for the mix.
   */
  async part(song: Song, index: number): Promise<Float32Array<ArrayBuffer>> {
    const wish = ++this.#wish
    const isOld = ({ ask }: Waiting) => ask.method === 'part' || ask.method === 'prepare'
    for (const old of this.#queue.filter(isOld)) old.reject(new Outdated())
    this.#queue = this.#queue.filter((each) => !isOld(each))
    const notes = JSON.stringify(song)
    this.#isPreparing = true
    try {
      for (let number = 0, hasMore = true; hasMore; number++) {
        hasMore = await this.#ask<boolean>({ method: 'prepare', song: notes, index, number }, true)
        if (wish !== this.#wish) throw new Outdated()
      }
      return await this.#ask({ method: 'part', song: notes, index }, true)
    } finally {
      if (wish === this.#wish) {
        this.#isPreparing = false
        this.#next()
      }
    }
  }

  /** One hit, or one note of the 808. */
  sound(index: number, track: string, lane: string, pitch: number, isUrgent: boolean): Promise<Float32Array<ArrayBuffer>> {
    return this.#ask({ method: 'sound', index, track, lane, pitch }, isUrgent)
  }

  dispose(): void {
    this.#worker.terminate()
    this.#reject(new Outdated())
  }

  #ask<T extends Answer>(ask: Ask, isUrgent = false): Promise<T> {
    if (this.#state.phase === 'failed') return Promise.reject(new Error('The engine has stopped'))
    return new Promise<T>((resolve, reject) => {
      const waiting: Waiting = { ask, isUrgent, resolve, reject }
      if (isUrgent) this.#queue.unshift(waiting)
      else this.#queue.push(waiting)
      this.#next()
    })
  }

  #next() {
    if (this.#running || this.#state.phase !== 'ready') return
    if (this.#isPreparing && !this.#queue[0]?.isUrgent) return
    this.#running = this.#queue.shift()
    if (this.#running) this.#send({ type: 'ask', id: ++this.#lastId, ask: this.#running.ask })
  }

  #take(data: FromEditor) {
    if (data.type === 'failed') this.#fail(data.reason)
    else if (data.type === 'progress') this.#change({ phase: 'loading', share: data.share })
    else {
      if (data.type === 'ready') this.#change({ phase: 'ready' })
      const running = this.#running
      if (data.type !== 'ready') this.#running = undefined
      if (data.type === 'answer') running?.resolve(data.answer as never)
      if (data.type === 'refused') running?.reject(new Error(data.reason))
      this.#next()
    }
  }

  #fail(reason: string) {
    this.#worker.terminate()
    this.#reject(new Error(reason))
    this.#change({ phase: 'failed' })
  }

  #reject(error: Error) {
    const waiting = [...(this.#running ? [this.#running] : []), ...this.#queue]
    this.#running = undefined
    this.#queue = []
    for (const { reject } of waiting) reject(error)
  }

  #send(message: ToEditor) {
    this.#worker.postMessage(message)
  }

  #change(state: EngineState) {
    this.#state = state
    this.#listeners.forEach((listener) => listener())
  }
}
