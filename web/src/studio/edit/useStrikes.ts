import { useEffect, useRef } from 'react'
import type { Kit } from '../../audio/kit.ts'
import type { LoopPlayer, Strike } from '../../audio/loopPlayer.ts'
import { gainOf, layerFor, voiceOf, type Preview, type TakeBuffers } from '../../audio/preview.ts'
import { STRENGTHS, type BeatEvent, type Edit } from '../../beat/edit.ts'
import type { Stroke } from '../../beat/pattern.ts'
import { presetInUse, type MixPreset } from '../../beat/preset.ts'

const MAX_PENDING = 50

/**
 * Plays single strokes at once, and swaps the loop when a new preview is ready. A recorded stroke is in the new loop,
 * so the sound of its key ends there.
 */
export function useStrikes(
  player: LoopPlayer,
  kit: Kit | undefined,
  takes: TakeBuffers | null,
  edit: Edit,
  preset: MixPreset | null,
  preview: Preview | null,
  rows: readonly Stroke[],
): (stroke: Stroke, velocity: number, recorded?: BeatEvent) => void {
  /** Turn and last recording of every stroke. */
  const turns = useRef(new Map<Stroke, { turn: number; recording: number }>())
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
    const used = presetInUse(preset, preview.edit)
    for (const stroke of rows) {
      const voice = voiceOf(kit, preview.edit.mix, used, stroke)
      for (const velocity of [STRENGTHS.normal, STRENGTHS.strong]) {
        const layer = layerFor(kit, stroke, velocity)
        kit.sounds
          .get(stroke)!
          .layers[layer].takes.forEach((_, take) => takes.get({ stroke, layer, take, voice }))
      }
    }
  }, [kit, takes, preset, preview, rows])

  return (stroke, velocity, recorded) => {
    if (!kit || !takes) return
    const layer = layerFor(kit, stroke, velocity)
    const { recordings } = kit.sounds.get(stroke)!.layers[layer]
    const last = turns.current.get(stroke) ?? { turn: 0, recording: -1 }
    // Two strengths can share a recording, so the next take can be the last one again.
    const isRepeat = recordings.length > 1 && recordings[last.turn % recordings.length] === last.recording
    const turn = last.turn + (isRepeat ? 1 : 0)
    const take = turn % recordings.length
    turns.current.set(stroke, { turn: turn + 1, recording: recordings[take] })
    const voice = voiceOf(kit, edit.mix, presetInUse(preset, edit), stroke)
    const strike = player.strike(
      takes.get({ stroke, layer, take, voice }),
      gainOf(voice, velocity) * (preview?.scale ?? 1),
    )
    if (recorded) pending.current = [...pending.current, { event: recorded, strike }].slice(-MAX_PENDING)
  }
}
