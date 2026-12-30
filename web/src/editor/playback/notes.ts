import { BASS, type Note } from '../song.ts'

// How the notes of a track become sounds that can be added up. A sound is one note, or one phrase of the 808 with what
// slides into it. It has a key: notes with the same key sound the same, apart from their level.

const RATE = 44100
const LOUDEST = 127
/** An 808 note fades this long after its end, unless the next one starts before. */
const RELEASE = 0.02
/** A snare turns the hats down from a moment before it to its release, as layers.hats does. */
const SNARE_BEFORE = 0.01
const SNARE_AFTER = 0.13

export type Sound = { key: string; start: number; level: number; notes: readonly Note[]; near: readonly number[] }
export type Timing = { perTick: number; hits: Readonly<Record<string, number>> }

/** As round() in Python: a half goes to the even number. */
function rounded(value: number): number {
  const result = Math.round(value)
  return value % 1 === 0.5 && result % 2 === 1 ? result - 1 : result
}
export const frameOf = (tick: number, perTick: number) => rounded(tick * perTick * RATE)

export function soundsOf(track: string, notes: readonly Note[], snares: readonly Note[], timing: Timing): Sound[] {
  const ordered = [...notes].sort((a, b) => a[0] - b[0])
  if (track === BASS) return phrases(ordered, timing.perTick)
  return ordered.map((note) => single(track, note, track === 'hats' ? snares : [], timing))
}

function single(track: string, note: Note, snares: readonly Note[], { perTick, hits }: Timing): Sound {
  const [tick, length, pitch, velocity, lane, , tune] = note
  const start = frameOf(tick, perTick)
  const lasts = (hits[lane] ?? RATE) / RATE / 2 ** (tune / 12)
  const near = snares.map((snare) => snare[0]).filter((snare) => {
    const after = (snare - tick) * perTick
    return after > -SNARE_AFTER && after < lasts + SNARE_BEFORE
  })
  // A drum has no length: it rings as long as it does.
  const held = pitch > 0 ? frameOf(tick + length, perTick) - start : 0
  const places = near.map((snare) => frameOf(snare, perTick) - start)
  return { key: JSON.stringify([track, lane, pitch, held, tune, places]), start, level: (velocity / LOUDEST) ** 2, notes: [note], near }
}

function phrases(notes: readonly Note[], perTick: number): Sound[] {
  const groups: Note[][] = []
  for (const note of notes) {
    if (note[5] && groups.length > 0) groups.at(-1)!.push(note)
    else groups.push([note])
  }
  return groups.map((group, number) => {
    const start = frameOf(group[0][0], perTick)
    const [tick, length] = group.at(-1)!
    const next = groups[number + 1]?.[0]
    const isCut = next !== undefined && (next[0] - tick - length) * perTick < RELEASE + 0.001
    const played: Note[] = isCut ? [...group, [next[0], 1, next[2], 0, '', false, 0]] : group
    const shape = played.map((note) => [frameOf(note[0], perTick) - start, frameOf(note[0] + note[1], perTick) - start, note[2]])
    // Its distortion follows its velocity, so a new velocity is a new sound.
    return { key: JSON.stringify([BASS, group[0][3], shape, isCut]), start, level: 1, notes: played, near: [] }
  })
}

/** What has to be added to come from one list of sounds to another. A factor below 0 takes a sound out. */
export function difference(before: readonly Sound[], after: readonly Sound[]): { sound: Sound; factor: number }[] {
  const changes = new Map<string, { sound: Sound; factor: number }>()
  for (const [sounds, sign] of [[before, -1], [after, 1]] as const) {
    for (const sound of sounds) {
      const place = `${sound.start} ${sound.key}`
      const known = changes.get(place)
      if (known) known.factor += sign * sound.level
      else changes.set(place, { sound, factor: sign * sound.level })
    }
  }
  return [...changes.values()].filter(({ factor }) => Math.abs(factor) > 1e-12)
}

// The ducking under the kick: down for a moment, then back at a fixed speed. The numbers are those of dsp.duck.

export type Ducking = { depth_db: number; hold: number; release: number }
const framesOf = (seconds: number) => rounded(seconds * RATE)
const ATTACK = framesOf(0.003)

/** The gain in some frames of a part that is `long` frames in all and played round and round. */
export function ducked(hits: readonly number[], { depth_db, hold, release }: Ducking, from: number, count: number, long: number): Float32Array<ArrayBuffer> {
  const down = framesOf(hold)
  const speed = depth_db / release / RATE
  const reductions = new Float64Array(count + ATTACK)
  const reach = ATTACK + down + Math.ceil(release * RATE) + 1
  for (const hit of hits) {
    for (const turn of [-long, 0, long]) {
      const first = hit + turn - ATTACK - (from - ATTACK)
      for (let k = Math.max(0, first); k < Math.min(reductions.length, first + reach); k++) {
        const since = k - first - (ATTACK + down - 1)
        reductions[k] = Math.max(reductions[k], since <= 0 ? depth_db : depth_db - speed * since)
      }
    }
  }
  const gains = new Float32Array(count).fill(1)
  let sum = 0
  for (let k = 0; k < reductions.length; k++) {
    sum += reductions[k]
    if (k < ATTACK) continue
    sum -= reductions[k - ATTACK]
    if (sum > 1e-9) gains[k - ATTACK] = 10 ** (-sum / ATTACK / 20)
    else sum = 0
  }
  return gains
}

/** The frames that a kick changes. */
export const duckedSpan = (hit: number, { hold, release }: Ducking) => ({
  from: hit - ATTACK - 1,
  count: 2 * ATTACK + framesOf(hold) + Math.ceil(release * RATE) + 4,
})
