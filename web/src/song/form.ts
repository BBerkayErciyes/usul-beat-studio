import type { Job, Length, SongRequest, Style } from '../api/beatApi.ts'
import { KEYS, LENGTHS, LIMITS } from '../api/limits.ts'

export const AUTO = 'auto'
export const OFF = 'off'
/** Which groove plays. It is sent as a layer, but has a field of its own and cannot be off. */
export const RHYTHM = 'rhythm'
/** The mix: polished, or the plain one on auto. The same is true for it. */
export const FINISH = 'finish'
export const POLISHED = 'polished'
/** What is sent with the layers and is none. */
export const NOT_LAYERS: readonly string[] = [RHYTHM, FINISH]

/** Only the layers that are not on auto. */
export type Layers = Readonly<Record<string, string>>

/** What stands in the form. An empty text leaves the choice to the seed. */
export type Form = { styleId: string; length: Length; bpm: string; key: string; seed: string; layers: Layers }
export type InvalidField = 'bpm' | 'seed'

const FIRST_STYLE = 'dark-atmos-draft'

/** A new song starts with the finished mix. A song that was made without it keeps the plain one, see formOf(). */
export function initialForm(styles: readonly Style[]): Form {
  const style = styles.find(({ id }) => id === FIRST_STYLE) ?? styles[0]
  return { styleId: style.id, length: '2min', bpm: '', key: '', seed: '', layers: offered({ [FINISH]: POLISHED }, style) }
}

/** The choices that this style offers too. An 808 of one style can be missing in another. */
export function offered(layers: Layers, style: Style): Layers {
  return Object.fromEntries(
    Object.entries(layers).filter(([layer, sound]) => {
      const sounds = style.layers.find(({ id }) => id === layer)?.sounds
      return sounds && ((sound === OFF && !NOT_LAYERS.includes(layer)) || sounds.includes(sound))
    }),
  )
}

/** What is left when every layer goes back to auto: the rhythm and the mix are no layers. */
export const withoutLayers = (layers: Layers): Layers =>
  Object.fromEntries(Object.entries(layers).filter(([id]) => NOT_LAYERS.includes(id)))

/** How many of the details are not left to the seed. */
export const countChosen = ({ bpm, key, seed, layers }: Form) =>
  [bpm.trim(), key, seed.trim()].filter(Boolean).length + Object.keys(layers).filter((id) => !NOT_LAYERS.includes(id)).length

/** The song failed and had layers turned off: what was left can have been silent. */
export const wasSilenced = (job: Job) => job.error?.code === 'GENERATION_FAILED' && Object.values(job.layers).includes(OFF)

/** The same choices with another one for this layer. */
export function chosenWith(layers: Layers, layer: string, sound: string): Layers {
  const next = { ...layers, [layer]: sound }
  if (sound === AUTO) delete next[layer]
  return next
}

const whole = (text: string, min: number, max: number) =>
  /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max

export function invalidFields({ bpm, seed }: Form, style: Style): InvalidField[] {
  const invalid: InvalidField[] = []
  if (bpm.trim() && !whole(bpm.trim(), style.tempo.min, style.tempo.max)) invalid.push('bpm')
  if (seed.trim() && !whole(seed.trim(), LIMITS.seed.min, LIMITS.seed.max)) invalid.push('seed')
  return invalid
}

export function toRequest({ styleId, length, bpm, key, seed, layers }: Form): SongRequest {
  return {
    styleId,
    length,
    ...(bpm.trim() && { bpm: Number(bpm) }),
    ...(key && { key }),
    ...(seed.trim() && { seed: Number(seed) }),
    ...(Object.keys(layers).length > 0 && { layers }),
  }
}

/** What a job and a saved song have in common. */
type Settings = Pick<Job, 'styleId' | 'bpm' | 'key' | 'seed' | 'layers'> & { length?: string | null }

/** The settings of a song, so that it can be made again or changed. Older beats have none. */
export function formOf(song: Settings, styles: readonly Style[]): Form | null {
  const style = styles.find((each) => each.id === song.styleId)
  if (!style) return null
  return {
    styleId: style.id,
    length: LENGTHS.find((length) => length === song.length) ?? '2min',
    bpm: song.bpm === undefined || song.bpm === null ? '' : String(song.bpm),
    key: song.key && (KEYS as readonly string[]).includes(song.key) ? song.key : '',
    seed: String(song.seed),
    layers: offered(song.layers, style),
  }
}
