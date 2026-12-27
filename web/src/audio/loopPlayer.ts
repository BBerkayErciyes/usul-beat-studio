/** The rate of the worker's WAV files. Without resampling the loop has exactly the length of the file. */
const SAMPLE_RATE = 44_100
const START_DELAY = 0.03
const FADE_IN = 0.003
const FADE_OUT = 0.01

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

  /** Starts the loop at a fraction of its length. `key` names the data, which is decoded only once. */
  async play(key: string, wav: ArrayBuffer, from: number): Promise<void> {
    this.stop()
    const turn = this.#turn
    this.#setState('loading')
    try {
      const context = this.#open()
      const [buffer] = await Promise.all([this.#decode(context, key, wav), context.resume()])
      if (turn === this.#turn) this.#start(context, buffer, from)
    } catch (error) {
      if (turn !== this.#turn) return
      this.stop()
      throw error
    }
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

  async #decode(context: AudioContext, key: string, wav: ArrayBuffer): Promise<AudioBuffer> {
    if (this.#decoded?.key === key) return this.#decoded.buffer
    try {
      // decodeAudioData takes the data away from its owner, so it gets a copy.
      const buffer = await context.decodeAudioData(wav.slice(0))
      this.#decoded = { key, buffer }
      return buffer
    } catch (error) {
      throw new DecodeError('The audio data cannot be decoded', { cause: error })
    }
  }

  #start(context: AudioContext, buffer: AudioBuffer, from: number): void {
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const fade = context.createGain()
    source.connect(fade).connect(this.#output!)

    const startedAt = context.currentTime + START_DELAY
    const offset = from * buffer.duration
    fade.gain.setValueAtTime(0, startedAt)
    fade.gain.linearRampToValueAtTime(1, startedAt + FADE_IN)
    source.start(startedAt, offset)
    this.#voice = { source, fade, startedAt, offset, duration: buffer.duration }
    this.#setState('playing')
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
