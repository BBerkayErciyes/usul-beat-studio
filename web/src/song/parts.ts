import type { Texts } from '../i18n/en.ts'
import { sectionKind } from './songFile.ts'

/** Nobody raps there. */
export const WITHOUT_WORDS: readonly string[] = ['intro', 'outro']

/** Hook, Hook 2, Verse, and so on. */
export function partNames(parts: readonly { name: string }[], t: Texts): string[] {
  const seen = new Map<string, number>()
  return parts.map(({ name }) => {
    const kind = sectionKind(name)
    const count = (seen.get(kind) ?? 0) + 1
    seen.set(kind, count)
    return `${t.sectionNames[kind] ?? kind}${count > 1 ? ` ${count}` : ''}`
  })
}

/** What the editor and the lyrics show before somebody has chosen: the heart of the song. */
export const firstHook = (parts: readonly { name: string }[]) =>
  Math.max(0, parts.findIndex(({ name }) => sectionKind(name) === 'hook'))
