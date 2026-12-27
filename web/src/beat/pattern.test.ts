import { describe, expect, test } from 'vitest'
import { midiFile } from '../test/fixtures.ts'
import { MidiError, parseMidi } from './midi.ts'
import { beatNumber, patternFromMidi, rowsOf } from './pattern.ts'

describe('a 9/8 file of the generator', () => {
  const { timeline, notes } = patternFromMidi(midiFile('roman'), [2, 2, 2, 3])

  test('has eight bars and every note', () => {
    expect(timeline.meter).toEqual([9, 8])
    expect(timeline.bars).toBe(8)
    expect(notes).toHaveLength(78)
    expect(notes.slice(0, 5).map(({ tick, stroke, velocity }) => [tick, stroke, velocity])).toEqual([
      [0, 'dum', 112],
      [479, 'dum', 101],
      [720, 'tek', 62],
      [845, 'ka', 58],
      [957, 'tek', 103],
    ])
  })

  test('starts every group with a stroke, at most the groove away from its beat', () => {
    for (let bar = 0; bar < 8; bar++) {
      for (const { start } of timeline.groups) {
        const nearest = notes.filter((note) => note.bar === bar && Math.abs(note.tick - start) <= 18)
        expect(nearest, `bar ${bar + 1}, tick ${start}`).not.toHaveLength(0)
      }
    }
  })

  test('has only darbuka rows, from high to low', () => {
    expect(rowsOf(notes)).toEqual(['ka', 'tek', 'dum'])
  })
})

test('a 4/4 file has both tracks and rows for the drums it uses', () => {
  const { timeline, notes } = patternFromMidi(midiFile('maqsum'), [2, 2])
  expect(timeline.ticksPerBar).toBe(1920)
  expect(notes).toHaveLength(82 + 99)
  expect(rowsOf(notes)).toEqual(['ka', 'tek', 'dum', 'closed_hat', 'clap', 'kick'])
})

test('beat numbers ignore the groove', () => {
  const { timeline } = patternFromMidi(midiFile('roman'), [2, 2, 2, 3])
  expect(beatNumber(timeline, 0)).toBe('1')
  expect(beatNumber(timeline, 479)).toBe('3')
  expect(beatNumber(timeline, 845)).toBe('4.5')
  expect(beatNumber(timeline, 900)).toBe('4.75')
})

test('running status and velocity 0 are understood', () => {
  const track = [0, 0x99, 64, 100, 60, 64, 0, 60, 63, 90, 0x87, 0x08, 0xff, 0x2f, 0]
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0]
  const file = [...header, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]
  expect(parseMidi(new Uint8Array(file).buffer)).toEqual({
    ticksPerQuarter: 480,
    meter: [4, 4],
    totalTicks: 1024,
    notes: [
      { tick: 0, note: 64, velocity: 100 },
      { tick: 120, note: 63, velocity: 90 },
    ],
  })
})

test('a broken file is an error, not an empty beat', () => {
  const file = midiFile('roman')
  expect(() => parseMidi(file.slice(0, 200))).toThrow(MidiError)
  expect(() => parseMidi(new TextEncoder().encode('<!doctype html><p>proxy').buffer)).toThrow(MidiError)
  expect(() => parseMidi(new ArrayBuffer(0))).toThrow(MidiError)
})
