import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { Loops } from './loops.ts'
import { edit, type Song } from './song.ts'

const song = JSON.parse(readFileSync('src/test/song.json', 'utf8')) as Song
/** 80 bytes. */
const sound = () => [new Float32Array(10), new Float32Array(10)]

test('keeps the preview of a part until its notes change', () => {
  const loops = new Loops(song)
  const made = sound()
  loops.set(song, 1, made)
  expect(loops.get(song, 1)).toBe(made)
  expect(loops.get(song, 0)).toBeUndefined()
  const track = Object.keys(song.song.parts[1].tracks)[0]
  const changed = edit(song, 1, track, [], 'one')
  expect(loops.get(changed, 1)).toBeUndefined()
  // An undo brings the same part back.
  expect(loops.get(song, 1)).toBe(made)
})

test('the one that was not heard for the longest time goes first', () => {
  const loops = new Loops(song, 200)
  loops.set(song, 0, sound())
  loops.set(song, 1, sound())
  loops.get(song, 0)
  loops.set(song, 2, sound())
  expect([0, 1, 2].map((index) => loops.get(song, index) !== undefined)).toEqual([true, false, true])
})

test('a track that the song did not have gets its level from all parts, so that preview is not kept', () => {
  const without = (of: Song, track: string): Song => ({
    ...of,
    song: { ...of.song, parts: of.song.parts.map((part) => ({ ...part, tracks: { ...part.tracks, [track]: [] } })) },
  })
  const loops = new Loops(without(song, 'kick'))
  loops.set(song, 1, sound())
  expect(loops.get(song, 1)).toBeUndefined()
})
