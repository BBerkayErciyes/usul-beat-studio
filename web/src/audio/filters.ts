import type { Shelf, Tail } from '../beat/preset.ts'
import { SAMPLE_RATE } from './loopPlayer.ts'

/**
 * Low frequencies stay, high ones change by `gainDb`, first order. The same arithmetic as
 * worker/src/usul_worker/filters.py. A BiquadFilterNode has a second order shelf only.
 */
export function highShelf(sound: Float32Array, { hz, gainDb }: Shelf): Float32Array {
  if (gainDb === 0) return sound
  const k = Math.tan((Math.PI * hz) / SAMPLE_RATE)
  const half = 10 ** (gainDb / 40)
  const total = 1 / half + k
  const now = (half + k) / total
  const before = (k - half) / total
  const pole = (1 / half - k) / total
  const result = new Float32Array(sound.length)
  let input = 0
  let output = 0
  for (let i = 0; i < sound.length; i++) {
    output = now * sound[i] + before * input + pole * output
    input = sound[i]
    result[i] = output
  }
  return result
}

/** After `holdMs` the sound fades out, by a factor of e in every `decayMs`. */
export function shorterTail(sound: Float32Array, { holdMs, decayMs }: Tail): Float32Array {
  return sound.map((sample, i) => sample * Math.exp(-Math.max(0, (i * 1000) / SAMPLE_RATE - holdMs) / decayMs))
}
