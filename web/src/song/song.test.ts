import { readdirSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import type { Style } from '../api/beatApi.ts'
import { fileName } from '../api/beatApi.ts'
import { job } from '../test/fixtures.ts'
import { chosenWith, formOf, initialForm, invalidFields, offered, toRequest } from './form.ts'
import { clockTime, parseSongFile, sectionKind, SONG_FORMATS } from './songFile.ts'

const DARK: Style = {
  id: 'dark-atmos-draft',
  name: 'Dark',
  tempo: { min: 136, max: 152 },
  mode: 'harmonic_minor',
  layers: [
    { id: 'rhythm', sounds: ['classic', 'dembow'] },
    { id: 'kick', sounds: ['kick-round', 'kick-boom'] },
    { id: '808', sounds: ['round'] },
  ],
}
const file = (content: object) => new TextEncoder().encode(JSON.stringify(content)).buffer

describe('the form', () => {
  test('leaves to the seed what is empty', () => {
    expect(toRequest(initialForm([DARK]))).toEqual({ styleId: DARK.id, length: '2min' })
    const chosen = { ...initialForm([DARK]), bpm: '144', key: 'F#', seed: '0' }
    expect(toRequest(chosen)).toEqual({ styleId: DARK.id, length: '2min', bpm: 144, key: 'F#', seed: 0 })
  })

  test.each(['135', '153', '144.5', 'fast'])('does not accept the tempo %s', (bpm) => {
    expect(invalidFields({ ...initialForm([DARK]), bpm }, DARK)).toEqual(['bpm'])
  })

  test('does not accept a seed that is too large', () => {
    expect(invalidFields({ ...initialForm([DARK]), seed: '4294967296' }, DARK)).toEqual(['seed'])
    expect(invalidFields({ ...initialForm([DARK]), seed: '4294967295' }, DARK)).toEqual([])
  })

  test('a rhythm is sent with the layers, goes back to auto, and is not taken to a style without it', () => {
    const chosen = chosenWith({ '808': 'off' }, 'rhythm', 'dembow')
    expect(toRequest({ ...initialForm([DARK]), layers: chosen }).layers).toEqual({ '808': 'off', rhythm: 'dembow' })
    expect(chosenWith(chosen, 'rhythm', 'auto')).toEqual({ '808': 'off' })
    expect(offered({ rhythm: 'cruise' }, DARK)).toEqual({})
    expect(offered({ rhythm: 'off' }, DARK)).toEqual({})
  })

  test('sends the layers that are not on auto', () => {
    const layers = { kick: 'kick-boom', '808': 'off' }
    expect(toRequest({ ...initialForm([DARK]), layers })).toEqual({ styleId: DARK.id, length: '2min', layers })
    expect(formOf(job({ layers }), [DARK])?.layers).toEqual(layers)
  })

  test('keeps only what the other style offers too', () => {
    const chosen = { kick: 'kick-boom', '808': 'weight', pad: 'off' }
    expect(offered(chosen, DARK)).toEqual({ kick: 'kick-boom' })
  })

  test('starts with the finished mix, but a song that was made without it keeps the plain one', () => {
    const style: Style = { ...DARK, layers: [...DARK.layers, { id: 'finish', sounds: ['polished'] }] }
    expect(toRequest(initialForm([style])).layers).toEqual({ finish: 'polished' })
    expect(formOf(job(), [style])?.layers).toEqual({})
    expect(formOf(job({ layers: { finish: 'polished' } }), [style])?.layers).toEqual({ finish: 'polished' })
  })

  test('takes the settings of a song, but not of an earlier beat', () => {
    expect(formOf(job(), [DARK])).toEqual({ styleId: DARK.id, length: '2min', bpm: '144', key: 'F', seed: '7', layers: {} })
    expect(formOf(job({ styleId: undefined, usulId: 'roman-9-8-2223' }), [DARK])).toBeNull()
  })
})

describe('beat.json', () => {
  test('reads what the worker writes now', () => {
    const newest = Math.max(
      ...readdirSync('../contracts/schemas').map((name) => Number(/^beat\.file\.v(\d+)\./.exec(name)?.[1] ?? 0)),
    )
    expect(SONG_FORMATS).toContain(newest)
  })

  test.each(SONG_FORMATS)('gives the sections with their place, format %i', (format_version) => {
    const info = parseSongFile(
      file({
        format_version,
        bpm: 144,
        key: 'F',
        mode: 'phrygian',
        seconds: 115,
        sections: [{ name: 'verse_b', start_seconds: 13.3, bars: 16 }],
      }),
    )
    expect(info).toMatchObject({ seconds: 115, sections: [{ name: 'verse_b', start: 13.3, bars: 16 }] })
    expect(sectionKind('verse_b')).toBe('verse')
    expect(clockTime(65.9)).toBe('1:05')
  })

  test('of an earlier beat has none', () => {
    expect(parseSongFile(file({ format_version: 4 }))).toBeNull()
  })
})

test('files are named as the backend names them', () => {
  expect(fileName(job({ key: 'F#' }), 'stems')).toBe('dark-atmos-draft-144bpm-Fsharp-seed7-2min-stems.zip')
  expect(fileName(job({ styleId: undefined, usulId: 'roman-9-8-2223', bpm: 110 }), 'wav')).toBe(
    'roman-9-8-2223-110-quarter-seed7.wav',
  )
})
