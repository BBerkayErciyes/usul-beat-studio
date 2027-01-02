/** KeyboardEvent.code names the place of a key, so the letters of the keyboard do not matter. */

export const DRUM_KEYS: Readonly<Record<string, string>> = {
  KeyA: 'kick',
  KeyS: 'snare',
  KeyD: 'clap',
  KeyF: 'closed_hat',
  KeyG: 'open_hat',
  KeyH: 'percussion',
}
/** Half tones above the lowest C. */
export const PITCH_KEYS: Readonly<Record<string, number>> = {
  KeyZ: 0,
  KeyS: 1,
  KeyX: 2,
  KeyD: 3,
  KeyC: 4,
  KeyV: 5,
  KeyG: 6,
  KeyB: 7,
  KeyH: 8,
  KeyN: 9,
  KeyJ: 10,
  KeyM: 11,
}
export const OCTAVE_KEYS: Readonly<Record<string, number>> = { Comma: -12, Period: 12 }

export type KeyNames = (code: string) => string
type LayoutMap = { get: (code: string) => string | undefined }

/** On a keyboard that the browser does not know, the English letters. */
const english: KeyNames = (code) => ({ Comma: ',', Period: '.' })[code] ?? code.replace('Key', '')

/** What is printed on the keys. Only Chromium tells. */
export async function keyNames(): Promise<KeyNames> {
  const { keyboard } = navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<LayoutMap> } }
  const map = await keyboard?.getLayoutMap?.().catch(() => undefined)
  if (!map) return english
  return (code) => map.get(code)?.toLocaleUpperCase() ?? english(code)
}
export { english }

export type Quantize = '16' | 'triplet' | 'off'

/** The place of the grid that a played hit belongs to. Around the end it is the start. */
export function quantized(tick: number, to: Quantize, total: number): number {
  const width = { '16': 120, triplet: 80, off: 1 }[to]
  return ((Math.round(tick / width) * width) % total + total) % total
}
