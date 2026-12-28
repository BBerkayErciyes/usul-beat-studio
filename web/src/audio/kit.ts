import type { Stroke } from '../beat/pattern.ts'
import { DecodeError, SAMPLE_RATE } from './loopPlayer.ts'

export type Layer = {
  /** The layer is used up to this velocity. */
  maxVelocity: number
  /** Left and right channel of every take. */
  takes: readonly (readonly [Float32Array, Float32Array])[]
  /** Which recording is behind each take. Layers can share one. */
  recordings: readonly number[]
}

export type KitSound = {
  gainDb: number
  pan: number
  /** Frame of every take where the stroke begins. */
  onsetFrames: number
  layers: readonly Layer[]
}

/** The sounds of the worker. They come from it, so there is no second copy. */
export type Kit = { id: string; format: number; sounds: ReadonlyMap<Stroke, KitSound> }

/** kit.json, written by worker/src/usul_worker/kit_bundle.py. */
export type KitDescription = {
  format_version: number
  sha256: string
  sample_rate: number
  frames: number
  sounds: Record<
    string,
    {
      gain_db: number
      pan: number
      onset_frames?: number
      layers: { max_velocity: number; takes: { start: number; frames: number; recording?: number }[] }[]
    }
  >
}

export async function decodeKit(description: KitDescription, wav: ArrayBuffer): Promise<Kit> {
  let audio: AudioBuffer
  try {
    // An offline context needs no user action, and this rate avoids resampling.
    audio = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(wav.slice(0))
  } catch (error) {
    throw new DecodeError('The kit cannot be decoded', { cause: error })
  }
  return cutKit(description, audio)
}

export function cutKit(
  description: KitDescription,
  audio: Pick<AudioBuffer, 'length' | 'numberOfChannels' | 'getChannelData'>,
): Kit {
  if (![1, 2].includes(description.format_version) || description.frames !== audio.length) {
    throw new DecodeError('The kit has an unknown format')
  }
  const left = audio.getChannelData(0)
  const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : left
  const sounds = Object.entries(description.sounds).map(([stroke, { gain_db, pan, onset_frames = 0, layers }]) => {
    const sound: KitSound = {
      gainDb: gain_db,
      pan,
      onsetFrames: onset_frames,
      layers: layers.map(({ max_velocity, takes }) => ({
        maxVelocity: max_velocity,
        takes: takes.map(
          ({ start, frames }) => [left.subarray(start, start + frames), right.subarray(start, start + frames)] as const,
        ),
        recordings: takes.map(({ recording }, take) => recording ?? take),
      })),
    }
    return [stroke as Stroke, sound] as const
  })
  return { id: description.sha256, format: description.format_version, sounds: new Map(sounds) }
}
