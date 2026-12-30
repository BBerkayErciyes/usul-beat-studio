import { useEffect, useRef } from 'react'
import type { Player } from '../audio/player.ts'
import type { EditorEngine } from './engine.ts'

export type Single = { track: string; lane: string; pitch: number }
type Channels = Float32Array<ArrayBuffer>[]

/** Interleaved stereo as two sides. */
export function sides(samples: Float32Array): Channels {
  const [left, right] = [new Float32Array(samples.length / 2), new Float32Array(samples.length / 2)]
  for (let frame = 0; frame < left.length; frame++) {
    left[frame] = samples[2 * frame]
    right[frame] = samples[2 * frame + 1]
  }
  return [left, right]
}

/** Plays a single hit at once. The ones in `wanted` are made ahead, the others when they are first asked for. */
export function useSounds(engine: EditorEngine, player: Player, part: number, wanted: readonly Single[], isReady: boolean) {
  const made = useRef(new Map<string, Promise<Channels>>())
  const names = JSON.stringify(wanted)

  function load({ track, lane, pitch }: Single, isUrgent: boolean): Promise<Channels> {
    const name = `${part}:${track}:${lane}:${pitch}`
    const known = made.current.get(name)
    if (known) return known
    const loading = engine.sound(part, track, lane, pitch, isUrgent).then(sides)
    made.current.set(name, loading)
    // So that the next key asks again.
    loading.catch(() => made.current.delete(name))
    return loading
  }

  useEffect(() => {
    if (isReady) for (const each of JSON.parse(names) as Single[]) load(each, false).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, part, names, isReady])

  return (sound: Single) => {
    load(sound, true)
      .then((channels) => player.hit(channels))
      .catch(() => {})
  }
}
