import { readFileSync } from 'node:fs'
import type { Job, Usul } from '../api/beatApi.ts'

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
}

export const MAQSUM: Usul = {
  id: 'darbuka-4-4-maqsum',
  name: 'Darbuka 4/4, maqsum (duyek)',
  version: 1,
  meter: '4/4',
  grouping: [2, 2],
  tempo: { unit: 'quarter', min: 60, max: 170 },
  verifiedByMusician: false,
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
    editable: true,
    createdAt: '2026-01-15T10:00:00Z',
    updatedAt: '2026-01-15T10:00:00Z',
    artifacts: [],
    ...changes,
  }
}
