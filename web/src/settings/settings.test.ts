import { describe, expect, test } from 'vitest'
import { job, KITS, MAQSUM, ROMAN } from '../test/fixtures.ts'
import {
  initialSettings,
  invalidFields,
  requestOf,
  tempoRange,
  toRequest,
  withJob,
  withLockedSeed,
  withUnit,
  withUsul,
} from './settings.ts'

const settings = initialSettings([MAQSUM, ROMAN])

test('the form starts with values the backend accepts', () => {
  expect(settings.usulId).toBe(ROMAN.id)
  expect(invalidFields(settings, ROMAN)).toEqual([])
  expect(toRequest(settings)).not.toHaveProperty('seed')
})

test('an unknown rhythm starts in the middle of its range', () => {
  const other = { ...ROMAN, id: 'new', tempo: { unit: 'eighth' as const, min: 100, max: 201 } }
  expect(initialSettings([other])).toMatchObject({ usulId: 'new', bpm: '151', unit: 'eighth' })
})

describe('tempo', () => {
  test('range and value follow the unit, so the speed stays', () => {
    expect(tempoRange(ROMAN, 'quarter')).toEqual({ min: 60, max: 160 })
    expect(tempoRange(ROMAN, 'eighth')).toEqual({ min: 120, max: 320 })
    expect(withUnit(settings, 'eighth')).toMatchObject({ bpm: '220', unit: 'eighth' })
    expect(withUnit(withUnit(settings, 'eighth'), 'quarter')).toEqual(settings)
  })

  test.each(['', '59', '161', '110.5', '1e2', '-80'])('refuses %j', (bpm) => {
    expect(invalidFields({ ...settings, bpm }, ROMAN)).toEqual(['bpm'])
  })

  test('another rhythm brings its own tempo', () => {
    expect(withUsul({ ...settings, density: 0.9 }, MAQSUM)).toMatchObject({ bpm: '95', density: 0.9 })
  })
})

describe('seed', () => {
  test('is sent only when it is locked', () => {
    expect(toRequest(withLockedSeed(settings, 0))).toMatchObject({ seed: 0 })
    expect(toRequest({ ...settings, seed: '5' })).not.toHaveProperty('seed')
  })

  test('is checked only when it is locked', () => {
    expect(invalidFields({ ...settings, seedLocked: true, seed: '4294967296' }, ROMAN)).toEqual(['seed'])
    expect(invalidFields({ ...settings, seed: 'x' }, ROMAN)).toEqual([])
  })

  test('changes for another take and stays for a repeat', () => {
    const beat = job({ seed: 42, density: 0.7 })
    expect(requestOf(beat, { sameSeed: false }, KITS)).toEqual({
      usulId: ROMAN.id,
      tempo: { bpm: 110, unit: 'quarter' },
      density: 0.7,
      variation: 0.4,
      groove: 0.5,
      kit: 'darbuka-deep',
    })
    expect(requestOf(beat, { sameSeed: true }, KITS).seed).toBe(42)
  })
})

test('settings of an earlier beat replace the form but not the seed', () => {
  const beat = job({ usulId: MAQSUM.id, tempo: { bpm: 150, unit: 'eighth' }, density: 0.1 })
  expect(withJob(withLockedSeed(settings, 9), beat, KITS)).toMatchObject({
    usulId: MAQSUM.id,
    bpm: '150',
    unit: 'eighth',
    density: 0.1,
    seedLocked: true,
    seed: '9',
  })
})

describe('kit', () => {
  test('is left to the server until one is chosen', () => {
    expect(toRequest(settings)).not.toHaveProperty('kit')
    expect(toRequest({ ...settings, kit: 'darbuka-dry' })).toMatchObject({ kit: 'darbuka-dry' })
  })

  test('of an earlier beat is used again only if new beats can have it', () => {
    expect(withJob(settings, job({ kit: 'synth-metal' }), KITS).kit).toBe('synth-metal')
    const old = job({ kit: 'synth-basic' })
    expect(withJob({ ...settings, kit: 'synth-metal' }, old, KITS).kit).toBeNull()
    expect(requestOf(old, { sameSeed: true }, KITS)).not.toHaveProperty('kit')
    expect(requestOf(job(), { sameSeed: true }, undefined)).not.toHaveProperty('kit')
  })
})
