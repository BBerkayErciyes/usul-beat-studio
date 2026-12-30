import { SAMPLE_RATE } from './rate.ts'
import { amplitude, type Vocal } from './vocal.ts'

const START_DELAY = 0.03
const FADE = 0.01
/** Beat and voice together, while they play. The export needs no room to spare. */
const WITH_VOCAL = 0.5

/** Safari has no outputLatency. */
const latencyOf = (context: AudioContext) => context.outputLatency || context.baseLatency || 0

export const channelsOf = (buffer: AudioBuffer) =>
  Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel))

function fadeOut(context: AudioContext, source: AudioBufferSourceNode, fade: GainNode, after = 0): void {
  const now = context.currentTime + after
  fade.gain.cancelScheduledValues(now)
  fade.gain.setValueAtTime(fade.gain.value, now)
  fade.gain.linearRampToValueAtTime(0, now + FADE)
  source.stop(now + FADE)
}

export class DecodeError extends Error {
  override name = 'DecodeError'
}

export type PlayerState = 'stopped' | 'loading' | 'playing'

type Voice = {
  source: AudioBufferSourceNode
  fade: GainNode
  buffer: AudioBuffer
  startedAt: number
  offset: number
  duration: number
  loop: boolean
}

/**
 * Plays one file at a time, a loop around and around and a song once. Creates its AudioContext on the first play,
 * which must follow a user action.
 */
export class Player {
  readonly #createContext: () => AudioContext
  readonly #listeners = new Set<() => void>()
  #context: AudioContext | undefined
  #output: GainNode | undefined
  #volume = 1
  #voice: Voice | undefined
  #decoded: { key: string; buffer: AudioBuffer } | undefined
  #state: PlayerState = 'stopped'
  #vocal: { key: string; vocal: Vocal } | null = null
  #sung: { source: AudioBufferSourceNode; fade: GainNode; level: GainNode } | undefined
  #key: string | null = null
  /** Changes with every play and stop, so that a slow decode notices that it is no longer wanted. */
  #turn = 0

  constructor(createContext = () => new AudioContext({ sampleRate: SAMPLE_RATE })) {
    this.#createContext = createContext
  }

  get state(): PlayerState {
    return this.#state
  }

  /** The file that plays or is loaded. */
  get key(): string | null {
    return this.#key
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /**
   * Starts at a fraction of the length. `key` names a file, which is decoded only once. A function loads the file
   * after the click, because a browser does not wait for sound that starts later.
   */
  async play(key: string, data: ArrayBuffer | (() => Promise<ArrayBuffer>), from: number, loop: boolean): Promise<void> {
    this.stop()
    const turn = this.#turn
    this.#key = key
    this.#setState('loading')
    try {
      const context = this.#open()
      const [buffer] = await Promise.all([this.#decode(context, key, data), context.resume()])
      if (turn === this.#turn) this.#start(context, buffer, from, loop)
    } catch (error) {
      if (turn !== this.#turn) return
      this.stop()
      throw error
    }
  }

  /**
   * Plays samples around and around. While the same `key` plays, the new ones go on at the same place, so that a change
   * is heard without a gap. Must follow a user action, like play().
   */
  async playLoop(key: string, channels: Float32Array<ArrayBuffer>[], from = 0): Promise<void> {
    const context = this.#open()
    const buffer = this.#bufferOf(context, channels)
    const before = this.#key === key ? this.#voice : undefined
    if (before) {
      const at = before.offset + context.currentTime + START_DELAY - before.startedAt
      // The old one is heard until the new one starts.
      this.#silence(START_DELAY)
      this.#start(context, buffer, (at % buffer.duration) / buffer.duration, true)
      return
    }
    this.stop()
    const turn = this.#turn
    this.#key = key
    this.#setState('loading')
    await context.resume()
    if (turn === this.#turn) this.#start(context, buffer, from, true)
  }

  /** One sound at once, over whatever plays. */
  hit(channels: Float32Array<ArrayBuffer>[]): void {
    const context = this.#open()
    void context.resume()
    const source = context.createBufferSource()
    source.buffer = this.#bufferOf(context, channels)
    source.connect(this.#output!)
    source.start()
  }

  /** Continues at another place. Does nothing while nothing plays. */
  seek(to: number): void {
    if (!this.#context || !this.#voice) return
    const { loop, buffer } = this.#voice
    this.#silence()
    this.#start(this.#context, buffer, to, loop)
  }

  stop(): void {
    this.#turn += 1
    this.#silence()
    this.#key = null
    this.#setState('stopped')
  }

  /** 0 to 1. Squared, because loudness does not follow the gain in a straight line. */
  setVolume(volume: number): void {
    this.#volume = volume
    this.#applyVolume()
  }

  /** The voice that is heard over the file `key`. A change is heard at once. */
  setVocal(key: string, vocal: Vocal | null): void {
    const before = this.#vocal
    this.#vocal = vocal && { key, vocal }
    this.#applyVolume()
    const onlyLevel =
      vocal && before?.key === key && before.vocal.channels === vocal.channels && before.vocal.offset === vocal.offset
    if (onlyLevel && this.#sung) {
      this.#sung.level.gain.setTargetAtTime(amplitude(vocal.gainDb), this.#context!.currentTime, 0.01)
    } else if (!onlyLevel) {
      this.#hush()
      this.#sing()
    }
  }

  /** For a recording. Must follow a user action. */
  async context(): Promise<AudioContext> {
    const context = this.#open()
    await context.resume()
    return context
  }

  /** The samples of a file, for an export. */
  async samples(key: string, data: ArrayBuffer): Promise<Float32Array[]> {
    const buffer = await this.#decode(this.#open(), key, data)
    return channelsOf(buffer)
  }

  /** Which second of the beat was heard at a time of the clock. Stays valid when the beat has ended. */
  heard(): ((time: number) => number) | null {
    const context = this.#context
    const voice = this.#voice
    if (!context || !voice) return null
    return (time) => voice.offset + time - voice.startedAt - latencyOf(context)
  }

  /** The audible place as a fraction of the length, or null while nothing plays. */
  position(): number | null {
    const context = this.#context
    const voice = this.#voice
    if (!context || !voice) return null
    const seconds = voice.offset + Math.max(0, context.currentTime - latencyOf(context) - voice.startedAt)
    return (voice.loop ? seconds % voice.duration : Math.min(seconds, voice.duration)) / voice.duration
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
      this.#output.gain.value = this.#level()
      this.#output.connect(this.#context.destination)
    }
    return this.#context
  }

  async #decode(context: AudioContext, key: string, source: ArrayBuffer | (() => Promise<ArrayBuffer>)): Promise<AudioBuffer> {
    if (this.#decoded?.key === key) return this.#decoded.buffer
    const data = typeof source === 'function' ? await source() : source
    try {
      // decodeAudioData takes the data away from its owner, so it gets a copy.
      const buffer = await context.decodeAudioData(data.slice(0))
      this.#decoded = { key, buffer }
      return buffer
    } catch (error) {
      throw new DecodeError('The audio data cannot be decoded', { cause: error })
    }
  }

  #start(context: AudioContext, buffer: AudioBuffer, from: number, loop: boolean): void {
    const startedAt = context.currentTime + START_DELAY
    const offset = from * buffer.duration
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = loop
    const fade = context.createGain()
    source.connect(fade).connect(this.#output!)
    fade.gain.setValueAtTime(0, startedAt)
    fade.gain.linearRampToValueAtTime(1, startedAt + FADE)
    source.onended = () => {
      if (this.#voice?.source !== source) return
      this.#voice = undefined
      this.#hush()
      this.#key = null
      this.#setState('stopped')
    }
    source.start(startedAt, offset)
    this.#voice = { source, fade, buffer, startedAt, offset, duration: buffer.duration, loop }
    this.#applyVolume()
    this.#sing()
    this.#setState('playing')
  }

  #level(): number {
    return this.#volume ** 2 * (this.#vocal && this.#vocal.key === this.#key ? WITH_VOCAL : 1)
  }

  #applyVolume(): void {
    if (this.#context) this.#output?.gain.setTargetAtTime(this.#level(), this.#context.currentTime, 0.01)
  }

  /** Starts the voice at its place, now or later, if it belongs to what plays. */
  #sing(): void {
    const context = this.#context
    if (!context || !this.#voice || !this.#vocal || this.#vocal.key !== this.#key) return
    const { channels, gainDb, offset } = this.#vocal.vocal
    const now = Math.max(context.currentTime + FADE, this.#voice.startedAt)
    // A loop goes around, and the voice goes on.
    const into = this.#voice.offset + now - this.#voice.startedAt - offset
    const buffer = this.#bufferOf(context, channels)
    if (into >= buffer.duration) return
    const source = context.createBufferSource()
    source.buffer = buffer
    const fade = context.createGain()
    const level = context.createGain()
    level.gain.value = amplitude(gainDb)
    source.connect(fade).connect(level).connect(this.#output!)
    const at = now + Math.max(0, -into)
    fade.gain.setValueAtTime(0, at)
    fade.gain.linearRampToValueAtTime(1, at + FADE)
    source.start(at, Math.max(0, into))
    this.#sung = { source, fade, level }
  }

  #hush(): void {
    if (!this.#context || !this.#sung) return
    const { source, fade } = this.#sung
    this.#sung = undefined
    fadeOut(this.#context, source, fade)
  }

  #bufferOf(context: AudioContext, channels: Vocal['channels']): AudioBuffer {
    const buffer = context.createBuffer(channels.length, channels[0].length, SAMPLE_RATE)
    channels.forEach((channel, index) => buffer.copyToChannel(channel, index))
    return buffer
  }

  #silence(after = 0): void {
    if (!this.#context || !this.#voice) return
    const { source, fade } = this.#voice
    this.#voice = undefined
    fadeOut(this.#context, source, fade, after)
    this.#hush()
  }

  #setState(state: PlayerState): void {
    if (this.#state === state) return
    this.#state = state
    this.#listeners.forEach((listener) => listener())
  }
}
