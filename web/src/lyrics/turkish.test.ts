import { expect, test } from 'vitest'
import { countSyllables, innerRhymes, rhymeOf } from './turkish.ts'

test.each([
  ['', 0],
  ['gidiyorum', 4],
  ['gidiyom', 3],
  ['saat', 2],
  ['kâğıt', 2],
  // The marks as signs of their own.
  ['ka\u0302g\u0306ıt', 2],
  ['IŞIK İÇİN', 4],
  ['Isparta’dan İzmir\'e', 7],
  ['Üç gün, beş gece - yağmur!', 7],
  ['Karanlık sokaklar benim evim', 10],
])('counts %s', (line, syllables) => {
  expect(countSyllables(line)).toEqual({ syllables, unclear: [] })
})

test.each([
  ['saat 3 gibi', ['3']],
  ['TRT izledim', ['TRT']],
  ['ABD yolunda', ['ABD']],
  ['hmm bilmem', ['hmm']],
  ['show bitti', ['show']],
  ['%100 benim', ['%100']],
])('cannot count %s', (line, unclear) => {
  expect(countSyllables(line).unclear).toEqual(unclear)
})

test('a line of capitals is counted as words', () => {
  expect(countSyllables('BU GECE BENİM')).toEqual({ syllables: 5, unclear: [] })
})

test.each([
  ['kapı', 'deniz', 0],
  ['sokak', 'duvar', 1],
  ['duman', 'zaman', 2],
  ['karanlık', 'yarattık', 3],
  // Capitals: I is ı and not i.
  ['KAPI', 'yazı', 3],
  ['KAPI', 'deri', 0],
  // Over the border of a word.
  ['bu gece', 'uyu hece', 3],
])('%s and %s rhyme at level %i', (one, other, level) => {
  expect(rhymeOf(one, other)).toMatchObject({ level, ending: '', repeat: false })
  expect(rhymeOf(other, one)).toMatchObject({ level })
})

test.each([
  ['geliyorum', 'biliyorum', 0, 'iyorum'],
  ['gidiyorum', 'biliyorum', 1, 'iyorum'],
  ['geldi', 'bildi', 0, 'di'],
  ['yollar', 'kollar', 2, 'lar'],
  ['evlerinden', 'yerlerinden', 1, 'lerinden'],
  ['ben de', 'sen de', 2, 'de'],
])('%s and %s are judged before their ending', (one, other, level, ending) => {
  expect(rhymeOf(one, other)).toMatchObject({ level, ending })
})

test('a word keeps a vowel when its ending is taken away', () => {
  expect(rhymeOf('oda', 'soda')).toMatchObject({ level: 3, ending: '' })
})

test('counts the syllables that sound alike', () => {
  expect(rhymeOf('karanlık', 'yarattık')?.syllables).toBe(3)
})

test('the same word twice is a repeat', () => {
  expect(rhymeOf('bu sokak', 'o Sokak!')).toMatchObject({ level: 0, repeat: true })
})

test('without a word there is nothing to compare', () => {
  expect(rhymeOf('', 'zaman')).toBeNull()
  expect(rhymeOf('zaman', '...')).toBeNull()
  expect(rhymeOf('zaman', 'TRT')).toBeNull()
})

test('finds rhymes inside a line', () => {
  expect(innerRhymes('karanlık bir akşam, yarattık')).toEqual(['karanlık'])
  expect(innerRhymes('karanlık karanlık')).toEqual([])
  expect(innerRhymes('')).toEqual([])
})
