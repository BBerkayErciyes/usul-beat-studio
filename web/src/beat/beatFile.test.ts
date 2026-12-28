import { expect, test } from 'vitest'
import { parseBeatFile } from './beatFile.ts'

const encode = (changes: object) =>
  new TextEncoder().encode(
    JSON.stringify({
      kit: { name: 'synth-basic', sha256: 'ab' },
      timing: { ticks_per_quarter: 480, microseconds_per_quarter: 631_579, ticks: 15_360 },
      events: [],
      mix: { darbuka_semitones: 0, strokes: [] },
      wav: { sample_rate: 44_100, frames: 891_284 },
      ...changes,
    }),
  ).buffer

test('format 3 names the kit and has the values of the preset', () => {
  const preset = {
    id: 'trap-1',
    darbuka_semitones: -2,
    strokes: [
      { stroke: 'tek', gain_db: -1.9, shelf: { hz: 1100, gain_db: -6 }, tail: null },
      { stroke: 'kick', gain_db: -1.4, shelf: null, tail: { hold_ms: 60, decay_ms: 120 } },
    ],
  }
  const file = parseBeatFile(encode({ format_version: 3, kit: { name: 'darbuka-deep', sha256: 'cd' }, preset }))!
  expect(file.edit.kit).toBe('darbuka-deep')
  expect(file.kitChecksum).toBe('cd')
  expect(file.preset).toEqual({
    id: 'trap-1',
    darbukaSemitones: -2,
    strokes: [
      { stroke: 'tek', gainDb: -1.9, shelf: { hz: 1100, gainDb: -6 }, tail: null },
      { stroke: 'kick', gainDb: -1.4, shelf: null, tail: { holdMs: 60, decayMs: 120 } },
    ],
  })
})

test('a beat of format 2 keeps its kit and has no preset', () => {
  const file = parseBeatFile(encode({ format_version: 2 }))!
  expect(file.edit.kit).toBe('synth-basic')
  expect(file.preset).toBeNull()
})

test('a beat of format 1 cannot be edited', () => {
  expect(parseBeatFile(encode({}))).toBeNull()
})
