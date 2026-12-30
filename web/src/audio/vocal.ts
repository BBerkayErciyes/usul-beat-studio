import { SAMPLE_RATE } from './rate.ts'

type Samples = Float32Array<ArrayBuffer>

/** A voice over a beat. */
export type Vocal = {
  name: string
  /** One or two, at SAMPLE_RATE, at the common level. */
  channels: readonly Samples[]
  /** Against the common level. */
  gainDb: number
  /** Seconds after the start of the beat. Negative: its beginning is not heard. */
  offset: number
}

export const GAIN_DB = { min: -24, max: 12 }
export const MAX_SECONDS = 600
const LEVEL_DB = -14
const CEILING = 10 ** (-1 / 20)
const FADE = Math.round(0.01 * SAMPLE_RATE)

export const amplitude = (db: number) => 10 ** (db / 20)
export const secondsOf = (vocal: Vocal) => vocal.channels[0].length / SAMPLE_RATE

/** The same sound, as loud as other voices where it is not silent. Null if there is nothing to hear. */
export function levelled(channels: readonly Samples[]): Samples[] | null {
  const block = 4096
  const powers: number[] = []
  for (let start = 0; start < channels[0].length; start += block) {
    let sum = 0
    let count = 0
    for (const channel of channels) {
      const end = Math.min(start + block, channel.length)
      for (let i = start; i < end; i++) sum += channel[i] ** 2
      count += end - start
    }
    powers.push(sum / count)
  }
  const loudest = powers.reduce((a, b) => Math.max(a, b), 0)
  if (loudest < 1e-9) return null
  // Pauses and breath do not count: 20 dB below the loudest block.
  const sounding = powers.filter((power) => power > loudest / 100)
  const gain = amplitude(LEVEL_DB) / Math.sqrt(sounding.reduce((a, b) => a + b, 0) / sounding.length)
  return channels.map((channel) => channel.map((sample) => sample * gain))
}

/** Seconds of the voice that are after the end of a song. */
export const cutSeconds = (vocal: Vocal, songSeconds: number) =>
  Math.max(0, vocal.offset + secondsOf(vocal) - songSeconds)

/**
 * Beat and voice, only turned down if they would be too loud together. A song keeps its length, a loop is repeated
 * until the voice has ended.
 */
export function mixDown(beat: readonly Float32Array[], vocal: Vocal, loop: boolean): Samples[] {
  const length = beat[0].length
  const start = Math.round(vocal.offset * SAMPLE_RATE)
  const end = start + vocal.channels[0].length
  const total = loop ? length * Math.max(1, Math.ceil(end / length)) : length
  const gain = amplitude(vocal.gainDb)
  let peak = 0
  const mixed = [0, 1].map((side) => {
    const own = beat[Math.min(side, beat.length - 1)]
    const voice = vocal.channels[Math.min(side, vocal.channels.length - 1)]
    const result = new Float32Array(total)
    for (let at = 0; at < total; at += length) result.set(own, at)
    for (let i = Math.max(0, start); i < Math.min(end, total); i++) {
      // Only where the voice is cut it needs a fade.
      const fade = Math.min(1, start < 0 ? i / FADE : 1, end > total ? (total - i) / FADE : 1)
      result[i] += voice[i - start] * gain * fade
    }
    for (const sample of result) peak = Math.max(peak, Math.abs(sample))
    return result
  })
  if (peak > CEILING) for (const side of mixed) for (let i = 0; i < total; i++) side[i] *= CEILING / peak
  return mixed
}

/** 24 bit PCM, like the files of the worker. */
export function encodeWav(channels: readonly Float32Array[]): Blob {
  const frames = channels[0].length
  const bytes = frames * channels.length * 3
  const header = new DataView(new ArrayBuffer(44))
  const text = (at: number, value: string) => [...value].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  header.setUint32(4, 36 + bytes, true)
  text(8, 'WAVEfmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, channels.length, true)
  header.setUint32(24, SAMPLE_RATE, true)
  header.setUint32(28, SAMPLE_RATE * channels.length * 3, true)
  header.setUint16(32, channels.length * 3, true)
  header.setUint16(34, 24, true)
  text(36, 'data')
  header.setUint32(40, bytes, true)
  const data = new Uint8Array(bytes)
  let at = 0
  for (let i = 0; i < frames; i++) {
    for (const channel of channels) {
      const value = Math.round(Math.max(-1, Math.min(1, channel[i])) * (2 ** 23 - 1))
      data[at++] = value
      data[at++] = value >> 8
      data[at++] = value >> 16
    }
  }
  return new Blob([header.buffer, data], { type: 'audio/wav' })
}
