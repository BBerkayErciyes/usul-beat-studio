import { afterEach, beforeEach, expect, test, vi } from 'vitest'

type Processor = {
  port: { onmessage: () => void; postMessage: (data: unknown) => void }
  process: (inputs: Float32Array[][]) => boolean
}
let create: () => Processor
const sent: unknown[] = []

beforeEach(async () => {
  sent.length = 0
  vi.stubGlobal('currentTime', 3)
  vi.stubGlobal('AudioWorkletProcessor', class {
    port = { onmessage: () => {}, postMessage: (data: unknown) => void sent.push(data) }
  })
  vi.stubGlobal('registerProcessor', (_: string, Tap: new () => Processor) => (create = () => new Tap()))
  vi.resetModules()
  // @ts-expect-error A worklet has no types.
  await import('./tap.worklet.js')
})
afterEach(() => void vi.unstubAllGlobals())

const block = (value: number) => [new Float32Array(128).fill(value)]

test('a microphone that drops out for a moment leaves silence, so that the rest stays in time', () => {
  const tap = create()
  tap.process([[]])
  for (const input of [block(0.5), [], block(0.25)]) expect(tap.process([input])).toBe(true)
  tap.port.onmessage()
  const [samples, end] = sent as [Float32Array, unknown]
  expect([samples[0], samples[128], samples[256]]).toEqual([0.5, 0, 0.25])
  expect(samples).toHaveLength(3 * 128)
  expect(end).toEqual({ startedAt: 3 })
  expect(tap.process([block(1)])).toBe(false)
})
