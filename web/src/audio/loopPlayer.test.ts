import { beforeEach, describe, expect, test, vi } from 'vitest'
import { DecodeError, loopPosition, LoopPlayer } from './loopPlayer.ts'

describe('loopPosition', () => {
  const voice = { startedAt: 10, offset: 0, duration: 16 }

  test('follows the audio clock and wraps at the end of the loop', () => {
    expect(loopPosition(10, voice, 0)).toBe(0)
    expect(loopPosition(14, voice, 0)).toBe(4)
    expect(loopPosition(26, voice, 0)).toBe(0)
    expect(loopPosition(10 + 5 * 16 + 1.5, voice, 0)).toBe(1.5)
  })

  test('is behind the clock by the output latency', () => {
    expect(loopPosition(14, voice, 0.25)).toBe(3.75)
    expect(loopPosition(26.1, voice, 0.25)).toBeCloseTo(15.85)
  })

  test('waits at the start until the first sound is audible', () => {
    expect(loopPosition(9.9, voice, 0)).toBe(0)
    expect(loopPosition(10.1, { ...voice, offset: 6 }, 0.25)).toBe(6)
  })

  test('starts at the chosen bar', () => {
    expect(loopPosition(12, { ...voice, offset: 15 }, 0)).toBe(1)
  })
})

function fakeContext() {
  const param = () => ({
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    setTargetAtTime: vi.fn(),
  })
  const sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; loop: boolean }[] = []
  const context = {
    currentTime: 100,
    outputLatency: 0.05,
    baseLatency: 0.01,
    destination: {},
    sources,
    createGain: () => ({ gain: param(), connect: (next: unknown) => next }),
    createBufferSource: () => {
      const source = { start: vi.fn(), stop: vi.fn(), loop: false, connect: (next: unknown) => next }
      sources.push(source)
      return source
    },
    decodeAudioData: vi.fn(async () => ({ duration: 16 })),
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  }
  return context
}

describe('LoopPlayer', () => {
  const wav = new ArrayBuffer(8)
  let context: ReturnType<typeof fakeContext>
  let create: ReturnType<typeof vi.fn<() => AudioContext>>
  let player: LoopPlayer

  beforeEach(() => {
    context = fakeContext()
    create = vi.fn(() => context as unknown as AudioContext)
    player = new LoopPlayer(create)
  })

  test('creates no audio context before the first play', async () => {
    player.setVolume(0.5)
    player.stop()
    expect(create).not.toHaveBeenCalled()
    await player.play('a', wav, 0)
    expect(create).toHaveBeenCalledOnce()
  })

  test('loops from the chosen place and reports the audible position', async () => {
    await player.play('a', wav, 0.5)
    const [source] = context.sources
    expect(source.loop).toBe(true)
    const [startedAt, offset] = source.start.mock.calls[0] as [number, number]
    expect(offset).toBe(8)
    context.currentTime = startedAt + 0.05 + 4
    expect(player.position()).toBeCloseTo(12 / 16)
  })

  test('another beat stops the old one', async () => {
    await player.play('a', wav, 0)
    await player.play('b', wav, 0)
    expect(context.sources).toHaveLength(2)
    expect(context.sources[0].stop).toHaveBeenCalledOnce()
    expect(context.sources[1].stop).not.toHaveBeenCalled()
  })

  test('a decode that ends after stop starts nothing', async () => {
    let finish: (buffer: { duration: number }) => void = () => {}
    context.decodeAudioData.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const playing = player.play('a', wav, 0)
    expect(player.state).toBe('loading')
    player.stop()
    finish({ duration: 16 })
    await playing
    expect(context.sources).toHaveLength(0)
    expect(player.state).toBe('stopped')
  })

  test('decodes the same beat once', async () => {
    await player.play('a', wav, 0)
    player.stop()
    await player.play('a', wav, 0)
    expect(context.decodeAudioData).toHaveBeenCalledOnce()
  })

  test('seek moves a playing loop and leaves a stopped one alone', async () => {
    player.seek(0.25)
    await player.play('a', wav, 0)
    player.seek(0.25)
    expect(context.sources[0].stop).toHaveBeenCalledOnce()
    expect(context.sources[1].start.mock.calls[0][1]).toBe(4)
    expect(player.state).toBe('playing')
  })

  test('a new version goes on at the same place, and a stopped player only starts with it', async () => {
    const version = { duration: 16 } as AudioBuffer
    player.swap('edit', version)
    expect(context.sources).toHaveLength(0)
    await player.play('edit', version, 0.25)
    const [startedAt] = context.sources[0].start.mock.calls[0] as [number, number]
    context.currentTime = startedAt + 14
    const before = player.position()
    player.swap('edit', { duration: 16 } as AudioBuffer)
    expect(player.position()).toBe(before)
    const [at, offset] = context.sources[1].start.mock.calls[0] as [number, number]
    expect(offset).toBeCloseTo((4 + at - startedAt) % 16, 9)
    expect(context.sources[0].stop.mock.calls[0][0]).toBeCloseTo(at + 0.01, 9)
    expect(context.decodeAudioData).not.toHaveBeenCalled()
  })

  test('places a key press where it was heard, also if the output timestamp leaves the latency out', async () => {
    await player.play('a', wav, 0)
    vi.spyOn(performance, 'now').mockReturnValue(5000)
    const stamp = (contextTime: number, performanceTime: number) =>
      Object.assign(context, { getOutputTimestamp: () => ({ contextTime, performanceTime }) })
    // Chromium: the sample 99.9 reached the speaker at 4990 ms.
    stamp(99.9, 4990)
    expect(player.heardAt(5000)).toBeCloseTo(99.91)
    // Firefox takes the latency of 50 ms off both values, which then say that there is none.
    stamp(99.95, 4950)
    expect(player.heardAt(5000)).toBeCloseTo(99.95)
    expect(player.heardAt(4900)).toBeCloseTo(99.85)
  })

  test('reports data that cannot be decoded and is stopped afterwards', async () => {
    context.decodeAudioData.mockRejectedValueOnce(new Error('bad data'))
    await expect(player.play('a', wav, 0)).rejects.toThrow(DecodeError)
    expect(player.state).toBe('stopped')
    expect(player.position()).toBeNull()
  })
})
