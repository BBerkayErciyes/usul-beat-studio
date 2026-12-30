import { expect, test, vi } from 'vitest'
import { Generator } from './generator.ts'
import type { FromWorker, ToWorker } from './protocol.ts'

class FakeWorker {
  onmessage: ((event: { data: FromWorker }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  readonly asked: ToWorker[] = []
  readonly terminate = vi.fn()
  postMessage(message: ToWorker) {
    this.asked.push(message)
    if (message.type === 'start') queueMicrotask(() => this.say({ type: 'ready' }))
  }
  say(data: FromWorker) {
    this.onmessage!({ data })
  }
}

function setUp() {
  const workers: FakeWorker[] = []
  const generator = new Generator(
    async () => ({ python: '', core: '', bytes: 1 }),
    () => {
      workers.push(new FakeWorker())
      return workers.at(-1) as unknown as Worker
    },
  )
  const asked = async (count: number) => vi.waitFor(() => expect(workers.at(-1)!.asked).toHaveLength(count))
  return { generator, workers, asked }
}
const SONG = { midi: new Uint8Array(), wav: new Uint8Array(), loop: null, file: '', bpm: 144, key: 'F' }

test('a worker that dies fails its songs, and the next song gets a new one', async () => {
  const { generator, workers, asked } = setUp()
  const lost = generator.make('one', () => {})
  await asked(2)
  workers[0].onerror!({ message: 'out of memory' })
  await expect(lost).rejects.toMatchObject({ code: 'OUT_OF_MEMORY' })
  expect(generator.state.phase).toBe('failed')

  const next = generator.make('two', () => {})
  await vi.waitFor(() => expect(workers).toHaveLength(2))
  await asked(2)
  workers[1].say({ type: 'made', id: 2, song: SONG })
  await expect(next).resolves.toBe(SONG)
})

test('Python without memory is started again, a refused song changes nothing', async () => {
  const { generator, workers, asked } = setUp()
  const refused = generator.make('one', () => {})
  await asked(2)
  workers[0].say({ type: 'refused', id: 1, reason: 'ValueError: no' })
  await expect(refused).rejects.toMatchObject({ code: 'GENERATION_FAILED' })
  expect(workers[0].terminate).not.toHaveBeenCalled()

  const full = generator.make('two', () => {})
  await asked(3)
  workers[0].say({ type: 'refused', id: 2, reason: 'numpy._core._exceptions._ArrayMemoryError: Unable to allocate' })
  await expect(full).rejects.toMatchObject({ code: 'OUT_OF_MEMORY' })
  expect(workers[0].terminate).toHaveBeenCalled()
})
