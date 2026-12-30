import type { FromWorker, ToWorker } from './protocol.ts'

type Bytes = Uint8Array<ArrayBuffer>
type Start = Extract<ToWorker, { type: 'start' }>
type Work = {
  count: number
  task: (number: number) => Bytes
  answer: (number: number, result: Bytes) => void
  /** Does a task here. Nothing else happens meanwhile. */
  own: (number: number) => void
}
type Helper = { worker: Worker; isReady: boolean; /** The tasks that it has. */ ids: Set<number> }

/** One that it does and one that waits, so that a helper goes on while this worker is busy. */
const TASKS = 2
/** Lets the answers in that have arrived. */
const turn = () => new Promise((resolve) => setTimeout(resolve))

/**
 * Other web workers with the same Python, that render parts of a song for the one that makes it. When one fails, the
 * others do its task, and without any the song is made by one worker, as slowly as before.
 */
export class Helpers {
  readonly #helpers = new Set<Helper>()
  #lastId = 0
  /** What to do when a helper is ready, has an answer, or is gone. Only while there is work. */
  #work: { next: () => void; answered: (id: number, result: Bytes) => void; lost: (ids: Iterable<number>) => void } | null = null

  constructor(count: number, start: Start, createWorker: () => Worker) {
    try {
      for (let i = 0; i < count; i++) this.#add(createWorker(), start)
    } catch {
      // A browser without workers inside of workers.
    }
  }

  get count(): number {
    return this.#helpers.size
  }

  /** Ends when every task is done, by the helpers or here. */
  async run({ count, task, answer, own }: Work): Promise<void> {
    const waiting = Array.from({ length: count }, (_, number) => number)
    const numbers = new Map<number, number>()
    let problem: { error: unknown } | undefined
    /** Continues the loop below when there is nothing to do here. */
    let wake = () => {}
    const next = () => {
      // First one for everybody.
      for (let tasks = 1; tasks <= TASKS; tasks++) {
        for (const helper of this.#helpers) {
          if (!helper.isReady || helper.ids.size >= tasks || waiting.length === 0) continue
          const number = waiting.shift()!
          const data = task(number)
          const id = ++this.#lastId
          helper.ids.add(id)
          numbers.set(id, number)
          helper.worker.postMessage({ type: 'help', id, task: data } satisfies ToWorker, [data.buffer])
        }
      }
    }
    const trying = (action: () => void) => {
      try {
        action()
      } catch (error) {
        problem = { error }
      }
      wake()
    }
    this.#work = {
      next: () => trying(next),
      answered: (id, result) =>
        trying(() => {
          const number = numbers.get(id)
          // Of a song that has failed meanwhile.
          if (number === undefined) return
          numbers.delete(id)
          answer(number, result)
        }),
      lost: (ids) => {
        for (const id of ids) {
          const number = numbers.get(id)
          if (number !== undefined) waiting.unshift(number)
          numbers.delete(id)
        }
      },
    }
    try {
      next()
      while (!problem && (waiting.length > 0 || numbers.size > 0)) {
        if (waiting.length > 0) {
          own(waiting.shift()!)
          await turn()
        } else await new Promise<void>((resolve) => (wake = resolve))
      }
    } finally {
      this.#work = null
    }
    if (problem) throw problem.error
  }

  #add(worker: Worker, start: Start) {
    const helper: Helper = { worker, isReady: false, ids: new Set() }
    this.#helpers.add(helper)
    worker.onerror = (event) => {
      event.preventDefault()
      this.#remove(helper)
    }
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'failed') return this.#remove(helper)
      if (data.type === 'ready') helper.isReady = true
      else if (data.type === 'helped') {
        helper.ids.delete(data.id)
        this.#work?.answered(data.id, data.result)
      } else return
      this.#work?.next()
    }
    worker.postMessage(start)
  }

  #remove(helper: Helper) {
    helper.worker.terminate()
    if (!this.#helpers.delete(helper)) return
    this.#work?.lost(helper.ids)
    this.#work?.next()
  }
}

type Browser = Pick<Navigator, 'hardwareConcurrency' | 'userAgent' | 'maxTouchPoints'> & { deviceMemory?: number }

/**
 * One is enough: with two or three a song was not ready earlier, and each takes some hundred megabytes. A phone has no
 * memory for any.
 */
export function helpersFor({ hardwareConcurrency: processors, userAgent, maxTouchPoints, deviceMemory = 8 }: Browser): number {
  // An iPad says that it is a Mac.
  const isMobile = /Mobi|Android|iPhone|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
  return !isMobile && processors >= 4 && deviceMemory >= 8 ? 1 : 0
}
