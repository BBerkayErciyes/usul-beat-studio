import type { Job } from '../../api/beatApi.ts'
import type { PythonFiles } from '../../python/load.ts'
import type { Opened } from '../engine.ts'
import type { Song } from '../song.ts'
import mixerUrl from './mixer.worklet.js?url&no-inline'
import type { FromComposer, FromEngine, FromMixer, Kept, State, ToComposer, ToEngine, Way } from './protocol.ts'

/** How each track followed the edit, and the milliseconds until it could be heard. */
export type Heard = Record<string, { way: Way; ms: number }>
type Edit = { ways?: Record<string, Way>; heard: Map<string, number>; resolve: (heard: Heard) => void; startedAt: number }
type Messages = { [K in (FromComposer | FromMixer | FromEngine)['type']]: Extract<FromComposer | FromMixer | FromEngine, { type: K }> }

const now = () => performance.timeOrigin + performance.now()

/** One part of a song, played round and round, whose notes can change while it plays. */
export class Playback {
  readonly #engine = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
  readonly #composer = new Worker(new URL('./composer.worker.ts', import.meta.url), { type: 'module' })
  readonly #waiting = new Map<string, { resolve: (message: never) => void; reject: (error: Error) => void }>()
  readonly #edits = new Map<number, Edit>()
  readonly #context: AudioContext
  #mixer!: AudioWorkletNode
  #lastEdit = 0

  constructor(context: AudioContext) {
    this.#context = context
  }

  async start(files: PythonFiles): Promise<string> {
    const [toEngine, fromComposer] = channel()
    const [toMixer, intoMixer] = channel()
    const engineReady = this.#next('ready')
    this.#engine.onmessage = this.#composer.onmessage = ({ data }: MessageEvent<FromComposer | FromEngine>) => this.#take(data)
    this.#engine.onerror = this.#composer.onerror = ({ message }) => this.#take({ type: 'failed', reason: message })
    this.#engine.postMessage({ type: 'start', files, composer: fromComposer } satisfies ToEngine, [fromComposer])
    this.#compose({ type: 'start', engine: toEngine, mixer: toMixer }, [toEngine, toMixer])
    await this.#context.audioWorklet.addModule(mixerUrl)
    this.#mixer = new AudioWorkletNode(this.#context, 'mixer', { numberOfInputs: 0, outputChannelCount: [2] })
    this.#mixer.port.onmessage = ({ data }: MessageEvent<FromMixer>) => this.#take(data)
    this.#mixer.connect(this.#context.destination)
    const { numbers } = await engineReady
    this.#mixer.port.postMessage({ type: 'open', numbers: JSON.parse(numbers), composer: intoMixer }, [intoMixer])
    return numbers
  }

  async open(job: Pick<Job, 'styleId' | 'bpm' | 'key' | 'length' | 'seed' | 'layers'>): Promise<Opened> {
    const opened = this.#next('opened')
    this.#compose({ type: 'open', payload: JSON.stringify(job) })
    return JSON.parse((await opened).answer) as Opened
  }

  /** Resolves when it can be heard. `complete` follows when every sound of it is there. */
  show(song: Song, index: number): { playable: Promise<void>; complete: Promise<Kept> } {
    const [playable, complete] = [this.#next('playable'), this.#next('complete')]
    this.#compose({ type: 'part', song, index })
    return { playable: playable.then(() => {}), complete: complete.then(({ kept }) => kept) }
  }

  play(playing: boolean) {
    this.#mixer.port.postMessage({ type: 'play', playing })
  }

  edit(song: Song): Promise<Heard> {
    const edit = ++this.#lastEdit
    const result = new Promise<Heard>((resolve) => this.#edits.set(edit, { heard: new Map(), resolve, startedAt: now() }))
    this.#compose({ type: 'edit', edit, song })
    return result
  }

  /** What was really played, for tests. */
  async record(frames: number) {
    const recorded = this.#next('recorded')
    this.#mixer.port.postMessage({ type: 'record', frames })
    return recorded
  }

  async state(): Promise<State> {
    const state = this.#next('state')
    this.#mixer.port.postMessage({ type: 'state' })
    return state
  }

  dispose() {
    this.#engine.terminate()
    this.#composer.terminate()
    this.#mixer.disconnect()
  }

  #compose(message: ToComposer, given: Transferable[] = []) {
    this.#composer.postMessage(message, given)
  }

  #next<K extends keyof Messages>(type: K): Promise<Messages[K]> {
    return new Promise((resolve, reject) => this.#waiting.set(type, { resolve, reject }))
  }

  #take(message: FromComposer | FromMixer | FromEngine) {
    if (message.type === 'failed') {
      for (const { reject } of this.#waiting.values()) reject(new Error(message.reason))
      console.error(message.reason)
      return
    }
    if (message.type === 'planned') this.#edits.get(message.edit)!.ways = message.ways
    if (message.type === 'heard') this.#edits.get(message.edit)!.heard.set(message.track, message.at)
    if (message.type === 'planned' || message.type === 'heard') return this.#settle(message.edit)
    this.#waiting.get(message.type)?.resolve(message as never)
    this.#waiting.delete(message.type)
  }

  #settle(number: number) {
    const { ways, heard, resolve, startedAt } = this.#edits.get(number)!
    if (!ways || Object.keys(ways).some((track) => !heard.has(track))) return
    this.#edits.delete(number)
    resolve(Object.fromEntries(Object.entries(ways).map(([track, way]) => [track, { way, ms: heard.get(track)! - startedAt }])))
  }
}

function channel(): [MessagePort, MessagePort] {
  const { port1, port2 } = new MessageChannel()
  return [port1, port2]
}
