import { expect, test } from 'vitest'
import { KITS } from '../test/fixtures.ts'
import { presetAfterChange } from './preset.ts'

const other = { ...KITS.defaultPreset, id: 'trap-other' }

// The same cases as in SoundApiTest of the backend.
test.each([
  ['the same kit keeps its preset', 'darbuka-deep', other, 'darbuka-deep', true, other],
  ['the same kit stays without one', 'darbuka-deep', null, 'darbuka-deep', true, null],
  ['another recorded kit takes it over', 'darbuka-deep', other, 'darbuka-dry', true, other],
  ['a kit without one gets the default', 'synth-basic', null, 'darbuka-deep', true, KITS.defaultPreset],
  ['the electronic kit has none', 'darbuka-deep', other, 'synth-metal', true, null],
  ['a rhythm without trap has none', 'darbuka-deep', null, 'darbuka-dry', false, null],
])('%s', (_name, kit, preset, next, hasTrap, expected) => {
  expect(presetAfterChange({ kit, preset }, next, KITS, hasTrap)).toBe(expected)
})
