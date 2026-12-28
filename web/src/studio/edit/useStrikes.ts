import { useEffect, useRef } from 'react'
import type { Kit } from '../../audio/kit.ts'
import type { LoopPlayer, Strike } from '../../audio/loopPlayer.ts'
import { gainOf, layerFor, type Preview, type TakeBuffers } from '../../audio/preview.ts'
import { semitonesOf, STRENGTHS, type BeatEvent, type Mix } from '../../beat/edit.ts'
import type { Stroke } from '../../beat/pattern.ts'

const MAX_PENDING = 50

/**
 * Plays single strokes at once, and swaps the loop when a new preview is ready. A recorded stroke is in the new loop,
 * so the sound of its key ends there.
 */
export function useStrikes(
  player: LoopPlayer,
  kit: Kit | undefined,
  takes: TakeBuffers | null,
  mix: Mix,
  preview: Preview | null,
  rows: readonly Stroke[],
): (stroke: Stroke, velocity: number, recorded?: BeatEvent) => void {
  const turns = useRef(new Map<string, number>())
  const pending = useRef<{ event: BeatEvent; strike: Strike }[]>([])

  useEffect(() => {
    if (!preview) return
    const at = player.swap('edit', preview.buffer)
    pending.current = pending.current.filter(({ event, strike }) => {
      if (!preview.edit.events.includes(event)) return true
      if (at !== null) strike.release(at)
      return false
    })
  }, [player, preview])

  // Tuned sounds are made before a key needs them.
  useEffect(() => {
    if (!kit || !takes || !preview) return
    for (const stroke of rows) {
      for (const velocity of [STRENGTHS.normal, STRENGTHS.strong]) {
        const layer = layerFor(kit, stroke, velocity)
        kit.sounds
          .get(stroke)!
          .layers[layer].takes.forEach((_, take) =>
            takes.get({ stroke, layer, take }, semitonesOf(preview.edit.mix, stroke)),
          )
      }
    }
  }, [kit, takes, preview, rows])

  return (stroke, velocity, recorded) => {
    if (!kit || !takes) return
    const layer = layerFor(kit, stroke, velocity)
    const turn = turns.current.get(stroke) ?? 0
    turns.current.set(stroke, turn + 1)
    const take = turn % kit.sounds.get(stroke)!.layers[layer].takes.length
    const buffer = takes.get({ stroke, layer, take }, semitonesOf(mix, stroke))
    const strike = player.strike(buffer, gainOf(kit, mix, stroke, velocity) * (preview?.scale ?? 1))
    if (recorded) pending.current = [...pending.current, { event: recorded, strike }].slice(-MAX_PENDING)
  }
}
