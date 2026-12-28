/**
 * Tuning of a sound by reading it faster or slower, with cubic Hermite interpolation. A higher sound gets shorter.
 * The same arithmetic as worker/src/usul_worker/pitch.py. `playbackRate` is not used, because browsers do not say
 * how they interpolate.
 */
export function tuned(sound: Float32Array, semitones: number): Float32Array {
  if (semitones === 0) return sound
  const ratio = 2 ** (semitones / 12)
  const last = sound.length - 1
  const result = new Float32Array(Math.floor(last / ratio) + 1)
  const at = (index: number) => sound[Math.max(0, Math.min(last, index))]
  for (let i = 0; i < result.length; i++) {
    const position = i * ratio
    const index = Math.min(Math.floor(position), last)
    const part = position - index
    const [before, here, after, later] = [at(index - 1), at(index), at(index + 1), at(index + 2)]
    const slope = 0.5 * (after - before)
    const curve = before - 2.5 * here + 2 * after - 0.5 * later
    const end = 0.5 * (later - before) + 1.5 * (here - after)
    result[i] = ((end * part + curve) * part + slope) * part + here
  }
  return result
}
