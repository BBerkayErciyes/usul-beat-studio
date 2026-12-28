import { clampDelay } from '../audio/latency.ts'
import type { Stroke } from '../beat/pattern.ts'
import { DEFAULTS } from './defaults.ts'

/** Places on the keyboard, KeyboardEvent.code. They do not depend on the language of the keyboard. */
export type KeyMap = Readonly<Record<Stroke, string>>

/** How a person plays. Remembered in this browser. */
export type PlayingSettings = {
  keys: KeyMap
  /** How late hits arrive, in milliseconds. Taken away from every recorded hit. */
  delay: number
  click: boolean
  quantize: boolean
}

/** Keys of the edit view that have another meaning. */
export const COMMAND_KEYS = { record: 'KeyR', step: 'KeyT', soft: 'Digit1', normal: 'Digit2', strong: 'Digit3' } as const

const STORED = 'usul-beat-playing'
const ALLOWED =
  /^(Key[A-Z]|Digit\d|Numpad\d|Semicolon|Quote|Comma|Period|Slash|Backslash|Bracket(Left|Right)|Minus|Equal|Backquote|IntlBackslash)$/
const isCommand = (code: string) => (Object.values(COMMAND_KEYS) as string[]).includes(code)

export const DEFAULT_PLAYING: PlayingSettings = { ...DEFAULTS.playing, delay: 0 }

export type Refusal = { reason: 'command' } | { reason: 'taken'; by: Stroke }

/** Gives a stroke another key, or says why not. */
export function assignKey(keys: KeyMap, stroke: Stroke, code: string): KeyMap | Refusal {
  if (!ALLOWED.test(code) || isCommand(code)) return { reason: 'command' }
  const by = strokeOf(keys, code)
  if (by && by !== stroke) return { reason: 'taken', by }
  return { ...keys, [stroke]: code }
}

export function strokeOf(keys: KeyMap, code: string): Stroke | undefined {
  return (Object.keys(keys) as Stroke[]).find((stroke) => keys[stroke] === code)
}

/** Reads what this browser remembers. Anything that is not valid becomes the default. */
export function loadPlaying(): PlayingSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(STORED) ?? '{}') as Partial<PlayingSettings>
    return {
      keys: isKeyMap(stored.keys) ? stored.keys : DEFAULT_PLAYING.keys,
      delay: typeof stored.delay === 'number' ? clampDelay(stored.delay) : DEFAULT_PLAYING.delay,
      click: stored.click ?? DEFAULT_PLAYING.click,
      quantize: stored.quantize ?? DEFAULT_PLAYING.quantize,
    }
  } catch {
    return DEFAULT_PLAYING
  }
}

export function storePlaying(settings: PlayingSettings): void {
  try {
    localStorage.setItem(STORED, JSON.stringify(settings))
  } catch {
    // A browser can refuse to store. The settings then last until the page closes.
  }
}

function isKeyMap(keys: unknown): keys is KeyMap {
  if (typeof keys !== 'object' || keys === null) return false
  const strokes = Object.keys(DEFAULT_PLAYING.keys)
  const codes = strokes.map((stroke) => (keys as Record<string, unknown>)[stroke])
  return (
    new Set(codes).size === strokes.length &&
    codes.every((code) => typeof code === 'string' && ALLOWED.test(code) && !isCommand(code))
  )
}

/** The letter on a key. `layout` has the letters of the real keyboard, where the browser tells them. */
export function keyLabel(code: string, layout?: ReadonlyMap<string, string>): string {
  const letter = layout?.get(code)
  if (letter) {
    // A keyboard with an ı is Turkish, and there the capital of i is İ.
    const isTurkish = [...layout!.values()].includes('ı')
    return letter.toLocaleUpperCase(isTurkish ? 'tr' : 'en')
  }
  return code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ')
}
