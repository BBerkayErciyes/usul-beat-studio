/** The rate of the worker's WAV files. Without resampling the loop has exactly the length of the file. */
export const SAMPLE_RATE = 44_100
const START_DELAY = 0.03
const FADE_IN = 0.003
const FADE_OUT = 0.01

/** Sounds start exactly on a sample, so the browser does not have to interpolate. */
const onSample = (seconds: number) => Math.ceil(seconds * SAMPLE_RATE - 1e-6) / SAMPLE_RATE

export class DecodeError extends Error {
  override name = 'DecodeError'
}

export type PlayerState = 'stopped' | 'loading' | 'playing'

type Voice = {
  source: AudioBufferSourceNode
  fade: GainNode
  startedAt: number
  offset: number
  duration: number
  /** When it has reached its full level. */
  fullAt: number
}

/**
 * Seconds inside the loop that are audible now. `now` is the time of the audio clock, which is ahead of the
 * speaker by the output latency.
 */
export function loopPosition(
  now: number,
  { startedAt, offset, duration }: Pick<Voice, 'startedAt' | 'offset' | 'duration'>,
  latency: number,
): number {
  const elapsed = Math.max(0, now - latency - startedAt)
  return (offset + elapsed) % duration
}

/** Plays one loop at a time. Creates its AudioContext on the first play, which must follow a user action. */
export class LoopPlayer {
  readonly #createContext: () => AudioContext
  readonly #listeners = new Set<() => void>()
  #context: AudioContext | undefined
  #output: GainNode | undefined
  #volume = 1
  #voice: Voice | undefined
  #decoded: { key: string; buffer: AudioBuffer } | undefined
  #state: PlayerState = 'stopped'
  /** Changes with every play and stop, so that a slow decode notices that it is no longer wanted. */
  #turn = 0

  constructor(createContext = () => new AudioContext({ sampleRate: SAMPLE_RATE })) {
    this.#createContext = createContext
  }

  get state(): PlayerState {
    return this.#state
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Starts the loop at a fraction of its length. `key` names a file, which is decoded only once. */
  async play(key: string, sound: ArrayBuffer | AudioBuffer, from: number): Promise<void> {
    this.stop()
    const turn = this.#turn
    this.#setState('loading')
    try {
      const context = this.#open()
      const [buffer] = await Promise.all([this.#decode(context, key, sound), context.resume()])
      if (turn === this.#turn) this.#start(context, buffer, from)
    } catch (error) {
      if (turn !== this.#turn) return
      this.stop()
      throw error
    }
  }

  /** Goes on with another version of the same loop, without moving the playhead. Both have the same length. */
  swap(key: string, buffer: AudioBuffer): void {
    const old = this.#voice
    const context = this.#context
    if (!context || !old) return
    this.#decoded = { key, buffer }
    const at = onSample(Math.max(context.currentTime + START_DELAY, old.fullAt, old.startedAt))
    old.fade.gain.setValueAtTime(1, at)
    old.fade.gain.linearRampToValueAtTime(0, at + FADE_OUT)
    old.source.stop(at + FADE_OUT)
    const { source, fade } = this.#schedule(context, buffer, at, (old.offset + at - old.startedAt) % old.duration)
    this.#voice = { ...old, source, fade, fullAt: at + FADE_OUT }
  }

  /** Continues at another place. Does nothing while no loop plays. */
  seek(to: number): void {
    if (!this.#context || !this.#voice || !this.#decoded) return
    this.#silence()
    this.#start(this.#context, this.#decoded.buffer, to)
  }

  stop(): void {
    this.#turn += 1
    this.#silence()
    this.#setState('stopped')
  }

  /** 0 to 1. Squared, because loudness does not follow the gain in a straight line. */
  setVolume(volume: number): void {
    this.#volume = volume
    if (this.#context) {
      this.#output?.gain.setTargetAtTime(volume ** 2, this.#context.currentTime, 0.01)
    }
  }

  /** The audible place as a fraction of the loop, or null while nothing plays. */
  position(): number | null {
    const context = this.#context
    if (!context || !this.#voice) return null
    // Safari has no outputLatency.
    const latency = context.outputLatency || context.baseLatency || 0
    return loopPosition(context.currentTime, this.#voice, latency) / this.#voice.duration
  }

  dispose(): void {
    this.stop()
    void this.#context?.close()
    this.#context = undefined
    this.#output = undefined
    this.#decoded = undefined
  }

  #open(): AudioContext {
    if (!this.#context) {
      this.#context = this.#createContext()
      this.#output = this.#context.createGain()
      this.#output.gain.value = this.#volume ** 2
      this.#output.connect(this.#context.destination)
    }
    return this.#context
  }

  async #decode(context: AudioContext, key: string, sound: ArrayBuffer | AudioBuffer): Promise<AudioBuffer> {
    if (!(sound instanceof ArrayBuffer)) {
      this.#decoded = { key, buffer: sound }
      return sound
    }
    if (this.#decoded?.key === key) return this.#decoded.buffer
    try {
      // decodeAudioData takes the data away from its owner, so it gets a copy.
      const buffer = await context.decodeAudioData(sound.slice(0))
      this.#decoded = { key, buffer }
      return buffer
    } catch (error) {
      throw new DecodeError('The audio data cannot be decoded', { cause: error })
    }
  }

  #start(context: AudioContext, buffer: AudioBuffer, from: number): void {
    const startedAt = onSample(context.currentTime + START_DELAY)
    const offset = onSample(from * buffer.duration)
    const { source, fade } = this.#schedule(context, buffer, startedAt, offset, FADE_IN)
    this.#voice = { source, fade, startedAt, offset, duration: buffer.duration, fullAt: startedAt + FADE_IN }
    this.#setState('playing')
  }

  #schedule(context: AudioContext, buffer: AudioBuffer, at: number, offset: number, fadeIn = FADE_OUT) {
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const fade = context.createGain()
    source.connect(fade).connect(this.#output!)
    fade.gain.setValueAtTime(0, at)
    fade.gain.linearRampToValueAtTime(1, at + fadeIn)
    source.start(at, offset)
    return { source, fade }
  }

  #silence(): void {
    if (!this.#context || !this.#voice) return
    const { source, fade } = this.#voice
    const now = this.#context.currentTime
    fade.gain.cancelScheduledValues(now)
    fade.gain.setValueAtTime(fade.gain.value, now)
    fade.gain.linearRampToValueAtTime(0, now + FADE_OUT)
    source.stop(now + FADE_OUT)
    this.#voice = undefined
  }

  #setState(state: PlayerState): void {
    if (this.#state === state) return
    this.#state = state
    this.#listeners.forEach((listener) => listener())
  }
}
