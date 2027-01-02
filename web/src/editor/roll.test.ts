import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { framed, inScale, louder, moved, nameOf, nextPitch, noteAt, put, resized, without } from './roll.ts'
import { edit, effectsOf, felt, notesOf, sameSong, switched, ticksOf, unfelt, withEffect, type Note, type Part, type Song } from './song.ts'

const SONG = JSON.parse(readFileSync('src/test/song.json', 'utf8')) as Song
/** With swing, which is the harder case. */
const part: Part = SONG.song.parts[0]
const straight: Part = { ...part, swing: 0 }
const MINOR = [0, 2, 3, 5, 7, 8, 10]
const note = (tick: number, length: number, pitch: number, velocity = 100): Note => [tick, length, pitch, velocity, '', false, 0]
const all = (notes: readonly Note[]) => new Set(notes.map(nameOf))
const pitches = (notes: readonly Note[]) => notes.map((each) => each[2])

describe('the key', () => {
  test('a pitch beside the scale goes to the closest note of it', () => {
    expect([60, 61, 64, 66, 71].map((pitch) => inScale(MINOR, pitch))).toEqual([60, 60, 63, 65, 70])
    for (let pitch = 24; pitch < 96; pitch++) expect(Math.abs(inScale(MINOR, pitch) - pitch)).toBeLessThanOrEqual(1)
  })

  test('the keys go from note to note of it', () => {
    expect([nextPitch(MINOR, 60, 1), nextPitch(MINOR, 60, -1), nextPitch(null, 60, 1)]).toEqual([62, 58, 61])
  })

  test('a chord that is moved stays in it, with as many notes', () => {
    const chord = [note(0, 480, 60), note(0, 480, 63), note(0, 480, 67)]
    const up = moved(straight, 'pad', chord, all(chord), chord[0], 0, 2, 120, MINOR)
    expect(pitches(up.notes)).toEqual([62, 65, 68])
    expect(up.chosen).toEqual(all(up.notes))
    expect(pitches(moved(straight, 'pad', chord, all(chord), chord[0], 0, 2, 120, null).notes)).toEqual([62, 65, 69])
  })
})

describe('moving', () => {
  test('a place of the grid and its played tick belong together, with swing too', () => {
    for (let tick = 0; tick < 1920; tick += 120) expect(unfelt(part, 'lead', felt(part, 'lead', tick))).toBe(tick)
    for (let tick = 0; tick < 1920; tick += 30) expect(Math.abs(unfelt(part, 'lead', felt(part, 'lead', tick)) - tick)).toBeLessThanOrEqual(1)
  })

  test('a moved note lands where the groove plays that step', () => {
    const first = note(0, 200, 60)
    const { notes } = moved(part, 'lead', [first], all([first]), first, 130, 0, 120, null)
    expect(notes[0][0]).toBe(felt(part, 'lead', 120))
    expect(notes[0][0]).toBeGreaterThan(120)
  })

  test('up and down alone never moves a note in time, not even at the end or off the grid', () => {
    for (const tick of [0, 7, ticksOf(part) - 20]) {
      const one = note(tick, 20, 60)
      expect(moved(part, 'lead', [one], all([one]), one, 0, 3, 120, null).notes).toEqual([note(tick, 20, 63)])
    }
  })

  test('notes stay inside the part and keep their distance', () => {
    const notes = [note(0, 480, 60), note(960, 480, 62)]
    const chosen = all(notes)
    const late = moved(straight, 'lead', notes, chosen, notes[0], 1e6, 0, 120, null).notes
    expect(late[1][0]).toBe(ticksOf(straight) - 120)
    expect(late[1][0] - late[0][0]).toBe(960)
    expect(late[1][0] + late[1][1]).toBe(ticksOf(straight))
    expect(moved(straight, 'lead', notes, chosen, notes[1], -1e6, 0, 120, null).notes).toEqual(notes)
  })
})

test('a length changes by steps, and a chosen group together', () => {
  const notes = [note(0, 480, 60), note(0, 240, 67)]
  const longer = resized(straight, 'pad', notes, all(notes), notes[0], 110, 120).notes
  expect(longer.map((each) => each[1])).toEqual([600, 360])
  const shortest = resized(straight, 'pad', notes, all(notes), notes[0], -1e6, 120).notes
  expect(shortest.map((each) => each[1])).toEqual([120, 30])
  const longest = resized(straight, 'pad', notes, all(notes), notes[0], 1e6, 120).notes
  expect(longest[0][1]).toBe(ticksOf(straight))
})

test('two notes of one pitch do not sound at once, chords do', () => {
  const notes = [note(0, 960, 60), note(0, 960, 64), note(960, 480, 60)]
  const next = put('lead', notes, note(480, 960, 60))
  expect(next.filter((each) => each[2] === 60).sort((a, b) => a[0] - b[0]).map((each) => each.slice(0, 2))).toEqual([[0, 480], [480, 480], [960, 480]])
  expect(next).toContain(notes[1])
  expect(put('lead', notes, note(0, 120, 60)).filter(([tick]) => tick === 0)).toHaveLength(2)
  // One at a time on the 808: what starts there gives way.
  expect(put('808', [note(0, 480, 36)], note(0, 480, 40))).toEqual([note(0, 480, 40)])
})

test('velocity, frame and removing', () => {
  const notes = [note(0, 480, 60, 80), note(480, 480, 64, 120), note(960, 480, 67)]
  const two = all(notes.slice(0, 2))
  expect(louder(notes, two, 60).map((each) => each[3])).toEqual([20, 60, 100])
  expect(louder(notes, two, 127).map((each) => each[3])).toEqual([87, 127, 100])
  expect(framed(notes, 470, 700, 60, 65)).toEqual(two)
  expect(without(notes, two)).toEqual([notes[2]])
  expect(noteAt(notes, 479, 60)).toBe(notes[0])
  expect(noteAt(notes, 480, 60)).toBeUndefined()
})

describe('switches', () => {
  const haze = [note(0, 1920, 66)]
  const withHaze = edit(SONG, 0, 'haze', haze, 'every')

  test('a texture is off here or in all hooks, and comes back as it was', () => {
    const off = switched(withHaze, withHaze, withHaze, 0, 'haze', false, 'every')
    expect(off.song.parts.map((each) => notesOf(each, 'haze').length)).toEqual([0, 0, 0])
    expect(notesOf(off.loop!.parts[0], 'haze')).toEqual([])
    const on = switched(off, withHaze, withHaze, 0, 'haze', true, 'every')
    expect(sameSong(on, withHaze)).toBe(true)
    const here = switched(withHaze, withHaze, withHaze, 0, 'haze', false, 'one')
    expect(here.song.parts.map((each) => notesOf(each, 'haze').length)).toEqual([0, 0, 1])
    // Opened without it, as an edited song can be: then it is the generated one.
    expect(notesOf(switched(off, off, withHaze, 0, 'haze', true, 'one').song.parts[0], 'haze')).toEqual(haze)
  })

  test('a transition goes and comes back in its place, and what the drums do stays', () => {
    const verse = { ...SONG.song.parts[1], end: ['riser', 'swell', 'drop', 'fill'], crashBars: [8] }
    const song: Song = { ...SONG, song: { ...SONG.song, parts: [SONG.song.parts[0], verse, SONG.song.parts[2]] } }
    expect(effectsOf(verse)).toEqual(['crashes', 'riser', 'swell'])
    let off = song
    for (const effect of effectsOf(verse)) off = withEffect(off, song, 1, effect, false, 'one')
    expect(off.song.parts[1]).toMatchObject({ end: ['drop', 'fill'], crashBars: [] })
    expect(sameSong(off, song)).toBe(false)
    let on = off
    for (const effect of ['swell', 'crashes', 'riser']) on = withEffect(on, song, 1, effect, true, 'one')
    expect(on).toEqual(song)
    // One that was never there cannot be added.
    expect(withEffect(song, song, 1, 'stop', true, 'one')).toBe(song)
    expect(withEffect(song, song, 0, 'crash', false, 'every').song.parts.map((each) => each.start)).toEqual([[], [], []])
  })
})
