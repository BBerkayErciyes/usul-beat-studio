/**
 * Syllables and rhymes of Turkish lines, computed from the spelling. No model and no dictionary, so it is a hint:
 * the list of endings is short and knows no meanings. See docs/design/lyrics.md.
 */

const VOWEL = /[aeıioöuü]/g
const PLAIN: Readonly<Record<string, string>> = { â: 'a', î: 'i', û: 'u' }
/** Written apart and spoken as a part of the word before. */
const ENCLITICS = new Set(['da', 'de', 'ta', 'te', 'mı', 'mi', 'mu', 'mü', 'ki', 'ya'])

/** I becomes ı and İ becomes i. A circumflex does not change the vowel. */
const lower = (text: string) =>
  text
    .normalize('NFC')
    .toLocaleLowerCase('tr')
    .replace(/[âîû]/g, (letter) => PLAIN[letter])

/** An apostrophe is no gap: İstanbul'da is one word. */
const tokens = (line: string) =>
  line
    .normalize('NFC')
    .replace(/['’‘`]/g, '')
    .split(/[^\p{L}\p{M}\p{N}%&+@$€₺]+/u)
    .filter(Boolean)

const vowelsOf = (text: string) => text.match(VOWEL)?.join('') ?? ''

/** Numbers, signs, abbreviations, and letters that Turkish does not have. */
function isUnclear(token: string, shouted: boolean): boolean {
  if (/[^\p{L}\p{M}]/u.test(token) || !vowelsOf(lower(token)) || /[qwx]/i.test(token)) return true
  // In a line of capitals nobody can tell an abbreviation from a word.
  return !shouted && token.length > 1 && token === token.toLocaleUpperCase('tr')
}

export type Count = {
  syllables: number
  /** What has to be written as it is said before the line can be counted. */
  unclear: readonly string[]
}

/** Every Turkish syllable has exactly one vowel. */
export function countSyllables(line: string): Count {
  const all = tokens(line)
  const shouted = !/\p{Ll}/u.test(line)
  const unclear = all.filter((token) => isUnclear(token, shouted))
  return { syllables: vowelsOf(lower(all.join(' '))).length, unclear }
}

function wordsOf(line: string): string[] {
  const words: string[] = []
  for (const word of tokens(line).map(lower)) {
    if (ENCLITICS.has(word) && words.length > 0) words[words.length - 1] += word
    else words.push(word)
  }
  return words
}

/** A is a or e, I is ı, i, u or ü, D is d or t. */
const spelled = (pattern: string) => pattern.replaceAll('A', '[ae]').replaceAll('I', '[ıiuü]').replaceAll('D', '[dt]')

// Longer ones first, because the first that fits is taken.
const ENDINGS = [
  ...['Iyorsunuz', 'Iyorlar', 'Iyorsun', 'Iyordum', 'Iyorum', 'Iyoruz', 'Iyordu', 'Iyor', 'Iyom', 'Iyon', 'Iyo'],
  ...['AcAksIn', 'AcAklAr', 'AcAğIm', 'AcAğIz', 'AcAk', 'IcAm', 'IcAz'],
  ...['DIlAr', 'mIşIm', 'mAlI', 'lArIm', 'lArI', 'IncA', 'ArAk'],
  ...['mIş', 'DIm', 'DIn', 'DIk', 'DIr', 'mAk', 'mAz', 'mAm', 'sIn', 'sAm', 'sAn', 'sIz', 'lIk', 'lAr', 'DAn', 'ken'],
  ...['DI', 'DA', 'sA', 'lI'],
].map((pattern) => new RegExp(`${spelled(pattern)}$`))
/** Too short to be trusted alone (kadın is not kad-ın), but common before another ending. */
const INNER = ['Im', 'In', 'I'].map((pattern) => new RegExp(`${spelled(pattern)}$`))

/** What both words end with and what has to be left of each for a rhyme. */
function withoutSharedEnding(one: string, other: string): { one: string; other: string; ending: string } {
  let ending = ''
  for (;;) {
    const shared = [...ENDINGS, ...(ending ? INNER : [])]
      .map((pattern) => pattern.exec(one)?.[0])
      .find((found) => {
        if (!found || !other.endsWith(found)) return false
        return [one, other].every((word) => {
          const stem = word.slice(0, -found.length)
          return stem.length > 1 && vowelsOf(stem)
        })
      })
    if (!shared) return { one, other, ending }
    ending = shared + ending
    one = one.slice(0, -shared.length)
    other = other.slice(0, -shared.length)
  }
}

export type Rhyme = {
  /** 0 nothing, 1 the last vowel, 2 also what follows it, 3 the vowels of two or more syllables. */
  level: 0 | 1 | 2 | 3
  /** How many syllables from the end have the same vowels, before a shared ending. */
  syllables: number
  /** The ending that both have. It rhymes always and says little, so it is not counted. */
  ending: string
  /** The same word twice is a repeat and no rhyme. */
  repeat: boolean
}

/** Compares the ends of two lines. Null when one of them has no word that can be read. */
export function rhymeOf(first: string, second: string): Rhyme | null {
  const a = wordsOf(first)
  const b = wordsOf(second)
  const lastA = a.pop()
  const lastB = b.pop()
  if (!lastA || !lastB || !vowelsOf(lastA) || !vowelsOf(lastB)) return null
  if (lastA === lastB) return { level: 0, syllables: 0, ending: '', repeat: true }

  const { one, other, ending } = withoutSharedEnding(lastA, lastB)
  const vowelsA = vowelsOf([...a, one].join(' '))
  const vowelsB = vowelsOf([...b, other].join(' '))
  let syllables = 0
  while (syllables < Math.min(vowelsA.length, vowelsB.length) && vowelsA.at(-1 - syllables) === vowelsB.at(-1 - syllables)) {
    syllables += 1
  }
  const tail = (word: string) => /[aeıioöuü][^aeıioöuü]*$/.exec(word)?.[0]
  const level = syllables > 1 ? 3 : syllables === 0 ? 0 : tail(one) === tail(other) ? 2 : 1
  return { level, syllables, ending, repeat: false }
}

/** Words inside the line whose last two vowels are those of its end. */
export function innerRhymes(line: string): string[] {
  const words = wordsOf(line)
  const last = words.pop()
  const end = vowelsOf(last ?? '').slice(-2)
  if (end.length < 2) return []
  return [...new Set(words.filter((word) => word !== last && vowelsOf(word).endsWith(end)))]
}
