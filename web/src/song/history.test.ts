import { expect, test } from 'vitest'
import { job } from '../test/fixtures.ts'
import { divided } from './history.ts'

const ids = (jobs: readonly { id: string }[]) => jobs.map(({ id }) => id)

test('the newest song, the unfinished ones and the one that still has its sound are current, the others are history', () => {
  const deleted = job({ id: 'old', state: 'COMPLETED', filesDeleted: true })
  const made = job({ id: 'made', state: 'COMPLETED' })
  expect(ids(divided([made, deleted]).current)).toEqual(['made'])
  expect(ids(divided([made, deleted]).earlier)).toEqual(['old'])

  const next = job({ id: 'next', state: 'QUEUED' })
  const running = job({ id: 'running', state: 'RENDERING' })
  expect(ids(divided([next, running, made, deleted]).current)).toEqual(['next', 'running', 'made'])

  const failed = job({ id: 'failed', state: 'FAILED' })
  expect(ids(divided([failed, made, deleted]).current)).toEqual(['failed', 'made'])
  expect(divided([])).toEqual({ current: [], earlier: [] })
})
