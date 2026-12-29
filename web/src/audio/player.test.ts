import { describe, expect, test, vi } from 'vitest'
import { DecodeError, Player } from './player.ts'

class Node {
  readonly gain = {
    value: 1,
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    cancelScheduledValues: () => {},
    setTargetAtTime: () => {},
  }
  buffer: unknown = null
  loop = false
  onended: (() => void) | null = null
  startedWith: number[] = []
  stopped = false
  connect = (next: Node) => next
  start = (...values: number[]) => {
    this.startedWith = values
  }
  stop = () => {
    this.stopped = true
  }
}

/** Ten seconds of sound, and a clock that the test moves. */
function setUp(decode: () => Promise<unknown> = async () => ({ duration: 10 })) {
  const sources: Node[] = []
  let decoded = 0
  const context = {
    currentTime: 0,
    outputLatency: 0,
    destination: new Node(),
    createGain: () => new Node(),
    createBufferSource: () => {
      const source = new Node()
      sources.push(source)
      return source
    },
    decodeAudioData: () => {
      decoded += 1
      return decode()
    },
    resume: async () => {},
    close: async () => {},
  }
  const player = new Player(() => context as unknown as AudioContext)
  return { player, context, sources, decodes: () => decoded }
}

const SOUND = new ArrayBuffer(4)

describe('player', () => {
  test('a loop goes around, a song ends', async () => {
    const { player, context, sources } = setUp()
    await player.play('loop', SOUND, 0, true)
    context.currentTime = 12.03
    expect(player.position()).toBeCloseTo(0.2)
    expect(sources[0].loop).toBe(true)

    await player.play('song', SOUND, 0, false)
    context.currentTime = 30
    expect(player.position()).toBe(1)
    sources[1].onended!()
    expect(player.state).toBe('stopped')
    expect(player.position()).toBeNull()
  })

  test('seeks without decoding again', async () => {
    const { player, sources, decodes } = setUp()
    await player.play('song', SOUND, 0, false)
    player.seek(0.5)
    expect(sources[0].stopped).toBe(true)
    expect(sources[1].startedWith[1]).toBe(5)
    // The old one ends now, and must not stop the new one.
    sources[0].onended!()
    expect(player.state).toBe('playing')
    expect(decodes()).toBe(1)
  })

  test('a slow file that is no longer wanted does not replace the one that plays', async () => {
    const answers: ((buffer: unknown) => void)[] = []
    const { player, sources } = setUp(() => new Promise((resolve) => answers.push(resolve)))
    const slow = player.play('slow', SOUND, 0, false)
    const wanted = player.play('wanted', SOUND, 0, false)
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    answers[1]({ duration: 10 })
    await wanted
    answers[0]({ duration: 99 })
    await slow
    player.seek(0.5)
    expect(sources.at(-1)!.startedWith[1]).toBe(5)
  })

  test('a stop while the file is decoded stays a stop', async () => {
    const { player, sources } = setUp()
    const playing = player.play('song', SOUND, 0, false)
    expect(player.state).toBe('loading')
    player.stop()
    await playing
    expect(player.state).toBe('stopped')
    expect(sources).toHaveLength(0)
  })

  test('says so when the browser cannot read the file', async () => {
    const { player } = setUp(() => Promise.reject(new Error('no')))
    await expect(player.play('song', SOUND, 0, false)).rejects.toBeInstanceOf(DecodeError)
    expect(player.state).toBe('stopped')
  })
})
