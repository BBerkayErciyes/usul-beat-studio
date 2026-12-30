import { expect, test } from 'vitest'
import { job } from '../test/fixtures.ts'
import { EditorEngine, Outdated } from './engine.ts'
import type { FromEditor, ToEditor } from './protocol.ts'
import type { Song } from './song.ts'

class FakeWorker {
  readonly sent: ToEditor[] = []
  onmessage: ((event: { data: FromEditor }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  isEnded = false
  postMessage = (message: ToEditor) => void this.sent.push(message)
  terminate = () => {
    this.isEnded = true
  }
  say = (data: FromEditor) => this.onmessage!({ data })
}

function setUp() {
  const worker = new FakeWorker()
  const engine = new EditorEngine({ python: 'p/', core: 'c', bytes: 1 }, () => worker as unknown as Worker)
  const asked = () => worker.sent.flatMap((message) => (message.type === 'ask' ? [message.ask.method] : []))
  return { worker, engine, asked }
}
const SONG = {} as Song

test('waits for Python, then does one thing at a time, and what is heard first', async () => {
  const { worker, engine, asked } = setUp()
  const opened = engine.open(job({ state: 'COMPLETED' }), null)
  expect(asked()).toEqual([])
  worker.say({ type: 'progress', share: 0.5 })
  expect(engine.state).toEqual({ phase: 'loading', share: 0.5 })
  worker.say({ type: 'ready' })
  void engine.sound(0, 'kick', 'kick', 0, false)
  const first = engine.part(SONG, 0)
  const second = engine.part(SONG, 1)
  await expect(first).rejects.toBeInstanceOf(Outdated)
  expect(asked()).toEqual(['open'])
  worker.say({ type: 'answer', id: 1, answer: '{"rolls": []}' })
  expect(await opened).toEqual({ rolls: [] })
  expect(asked()).toEqual(['open', 'part'])
  worker.say({ type: 'answer', id: 2, answer: new Float32Array(2) })
  expect(await second).toHaveLength(2)
  expect(asked()).toEqual(['open', 'part', 'sound'])
})

test('a refusal is for one question, the end of the worker for all', async () => {
  const { worker, engine } = setUp()
  worker.say({ type: 'ready' })
  const refused = engine.part(SONG, 0)
  const waiting = engine.gains()
  worker.say({ type: 'refused', id: 1, reason: 'EditError' })
  await expect(refused).rejects.toThrow('EditError')
  worker.onerror!({ message: 'memory' })
  await expect(waiting).rejects.toThrow('memory')
  expect(engine.state).toEqual({ phase: 'failed' })
  expect(worker.isEnded).toBe(true)
  await expect(engine.gains()).rejects.toThrow()
})
