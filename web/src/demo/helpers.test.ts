import { expect, test, vi } from 'vitest'
import { Helpers, helpersFor } from './helpers.ts'
import type { FromWorker, ToWorker } from './protocol.ts'

class FakeWorker {
  onmessage: ((event: { data: FromWorker }) => void) | null = null
  onerror: ((event: { preventDefault: () => void }) => void) | null = null
  readonly asked: ToWorker[] = []
  readonly terminate = vi.fn()
  postMessage(message: ToWorker) {
    this.asked.push(message)
  }
  say(data: FromWorker) {
    this.onmessage!({ data })
  }
  get ids() {
    return this.asked.flatMap((message) => (message.type === 'help' ? [message.id] : []))
  }
}

function setUp() {
  const worker = new FakeWorker()
  const start = { type: 'start', python: '', core: '', bytes: 1, helpers: 0, isHelper: true } as const
  const helpers = new Helpers(1, start, () => worker as unknown as Worker)
  const done: string[] = []
  const work = (count: number) => ({
    count,
    task: (number: number) => new Uint8Array([number]),
    answer: (number: number) => void done.push(`helper ${number}`),
    own: (number: number) => void done.push(`own ${number}`),
  })
  return { worker, helpers, done, work }
}
const result = new Uint8Array(1)

test('both work, and every task is done once', async () => {
  const { worker, helpers, done, work } = setUp()
  worker.say({ type: 'ready' })
  const running = helpers.run(work(4))
  await vi.waitFor(() => expect(done).toEqual(['own 2', 'own 3']))
  for (const id of worker.ids) worker.say({ type: 'helped', id, result })
  await running
  expect(done.sort()).toEqual(['helper 0', 'helper 1', 'own 2', 'own 3'])
})

test('nobody waits for a helper that is not ready', async () => {
  const { helpers, done, work } = setUp()
  await helpers.run(work(2))
  expect(done).toEqual(['own 0', 'own 1'])
})

test('the tasks of a helper that is lost are done here', async () => {
  const { worker, helpers, done, work } = setUp()
  worker.say({ type: 'ready' })
  const running = helpers.run(work(2))
  await vi.waitFor(() => expect(worker.ids).toHaveLength(2))
  worker.say({ type: 'failed', reason: 'out of memory' })
  await running
  expect(done.sort()).toEqual(['own 0', 'own 1'])
  expect(worker.terminate).toHaveBeenCalled()
  expect(helpers.count).toBe(0)
})

test('a late answer of a song that has failed does not get into the next one', async () => {
  const { worker, helpers, done, work } = setUp()
  worker.say({ type: 'ready' })
  const failing = helpers.run({ ...work(3), own: () => { throw new Error('no') } })
  await expect(failing).rejects.toThrow('no')
  const old = worker.ids
  const running = helpers.run(work(1))
  for (const id of old) worker.say({ type: 'helped', id, result })
  await running
  expect(done).toEqual(['own 0'])
})

test('a phone, an iPad and a small computer get no helper', () => {
  const desktop = { hardwareConcurrency: 8, userAgent: 'Windows NT 10.0', maxTouchPoints: 0 }
  expect(helpersFor(desktop)).toBe(1)
  expect(helpersFor({ ...desktop, deviceMemory: 4 })).toBe(0)
  expect(helpersFor({ ...desktop, hardwareConcurrency: 2 })).toBe(0)
  expect(helpersFor({ ...desktop, userAgent: 'iPhone Mobile' })).toBe(0)
  expect(helpersFor({ ...desktop, userAgent: 'Macintosh', maxTouchPoints: 5 })).toBe(0)
})
