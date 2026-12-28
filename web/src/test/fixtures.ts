import { readFileSync } from 'node:fs'
import type { Job, Usul } from '../api/beatApi.ts'
import type { Kits } from '../beat/preset.ts'

/** Real files of the generator: usul-beat generate, density 0.7, seeds 1 and 201. */
export function midiFile(name: 'roman' | 'maqsum'): ArrayBuffer {
  return new Uint8Array(readFileSync(`src/test/${name}.mid`)).buffer
}

export const ROMAN: Usul = {
  id: 'roman-9-8-2223',
  name: 'Roman 9/8, two-dum form, 2+2+2+3',
  version: 1,
  meter: '9/8',
  grouping: [2, 2, 2, 3],
  tempo: { unit: 'quarter', min: 60, max: 160 },
  verifiedByMusician: false,
  drumStyles: [],
}

export const MAQSUM: Usul = {
  id: 'darbuka-4-4-maqsum',
  name: 'Darbuka 4/4, maqsum (duyek)',
  version: 1,
  meter: '4/4',
  grouping: [2, 2],
  tempo: { unit: 'quarter', min: 60, max: 170 },
  verifiedByMusician: false,
  drumStyles: ['rock', 'funk', 'hiphop'],
}

export const KITS: Kits = {
  defaultKit: 'darbuka-deep',
  defaultPreset: {
    id: 'trap-1',
    darbukaSemitones: -2,
    strokes: [
      { stroke: 'tek', gainDb: -2, shelf: { hz: 1100, gainDb: -6 } },
      { stroke: 'kick', gainDb: -1, tail: { holdMs: 60, decayMs: 120 } },
    ],
  },
  kits: [
    { id: 'darbuka-dry', offered: true, presets: true, sha256: 'aa' },
    { id: 'darbuka-deep', offered: true, presets: true, sha256: 'bb' },
    { id: 'synth-metal', offered: true, presets: false, sha256: 'cc' },
    { id: 'synth-basic', offered: false, presets: false, sha256: 'dd' },
  ],
}

export function job(changes: Partial<Job> = {}): Job {
  return {
    id: '5f0c1c4e-0000-4000-8000-000000000001',
    state: 'QUEUED',
    attempt: 0,
    version: 0,
    usulId: ROMAN.id,
    verifiedByMusician: false,
    tempo: { bpm: 110, unit: 'quarter' },
    bars: 8,
    density: 0.5,
    variation: 0.4,
    groove: 0.5,
    seed: 7,
    modelVersion: 'rule-v1',
    kit: 'darbuka-deep',
    editable: true,
    createdAt: '2026-01-15T10:00:00Z',
    updatedAt: '2026-01-15T10:00:00Z',
    artifacts: [],
    ...changes,
  }
}
