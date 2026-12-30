import { describe, expect, test, vi } from 'vitest'
import { DecodeError, Player } from './player.ts'

class Node {
  target = 1
  readonly gain = {
    value: 1,
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    cancelScheduledValues: () => {},
    setTargetAtTime: (value: number) => {
      this.target = value
    },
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
  const gains: Node[] = []
  let decoded = 0
  const context = {
    currentTime: 0,
    outputLatency: 0,
    destination: new Node(),
    createGain: () => {
      gains.push(new Node())
      return gains.at(-1)!
    },
    createBuffer: (_: number, length: number) => ({ duration: length / 44_100, copyToChannel: () => {} }),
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
  return { player, context, sources, output: () => gains[0], decodes: () => decoded }
}

const SOUND = new ArrayBuffer(4)

describe('player', () => {
  const samples = (seconds: number) => [new Float32Array(seconds * 44_100), new Float32Array(seconds * 44_100)]

  test('a changed loop goes on where the old one is', async () => {
    const { player, context, sources } = setUp()
    await player.playLoop('part', samples(4))
    expect(sources[0].startedWith).toEqual([0.03, 0])
    context.currentTime = 5.03
    await player.playLoop('part', samples(4))
    expect(sources[0].stopped).toBe(true)
    expect(sources[1].startedWith[0]).toBeCloseTo(5.06)
    expect(sources[1].startedWith[1]).toBeCloseTo(1.03)
    expect(player.state).toBe('playing')
    expect(player.position()).toBeCloseTo(1.03 / 4)

    await player.playLoop('another part', samples(2))
    expect(sources[2].startedWith[1]).toBe(0)
  })

  test('a hit sounds over a loop and does not stop it', async () => {
    const { player, sources } = setUp()
    await player.playLoop('part', samples(4))
    player.hit(samples(1))
    expect(sources[1].startedWith).toEqual([])
    expect(sources[0].stopped).toBe(false)
    expect(player.key).toBe('part')
  })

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

  describe('a voice', () => {
    const vocal = { name: 'v', channels: [new Float32Array(44_100 * 4)], gainDb: 0, offset: 2 }

    test('starts with the beat, at its place, and stops with it', async () => {
      const { player, sources } = setUp()
      player.setVocal('song', vocal)
      await player.play('song', SOUND, 0, false)
      expect(sources).toHaveLength(2)
      expect(sources[1].startedWith[0]).toBeCloseTo(2.03)
      expect(sources[1].startedWith[1]).toBe(0)
      player.stop()
      expect(sources[1].stopped).toBe(true)
    })

    test('is joined in the middle after a jump, and moves with its start', async () => {
      const { player, context, sources } = setUp()
      player.setVocal('song', vocal)
      await player.play('song', SOUND, 0.3, false)
      expect(sources[1].startedWith[1]).toBeCloseTo(1)
      context.currentTime = 1.03
      player.setVocal('song', { ...vocal, offset: 3 })
      expect(sources[1].stopped).toBe(true)
      expect(sources[2].startedWith[1]).toBeCloseTo(1.01)
      player.setVocal('song', { ...vocal, offset: 3, gainDb: -6 })
      expect(sources).toHaveLength(3)
    })

    test('is not heard over another file, which keeps its level', async () => {
      const { player, sources, output } = setUp()
      player.setVocal('song', vocal)
      await player.play('song', SOUND, 0, false)
      expect(output().target).toBe(0.5)
      await player.play('other', SOUND, 0, false)
      expect(sources).toHaveLength(3)
      expect(output().target).toBe(1)
    })

    test('knows which second was heard, even afterwards', async () => {
      const { player, context } = setUp()
      await player.play('song', SOUND, 0.5, false)
      const heard = player.heard()!
      context.outputLatency = 0.1
      player.stop()
      expect(heard(1.03)).toBeCloseTo(5.9)
    })
  })

  test('says so when the browser cannot read the file', async () => {
    const { player } = setUp(() => Promise.reject(new Error('no')))
    await expect(player.play('song', SOUND, 0, false)).rejects.toBeInstanceOf(DecodeError)
    expect(player.state).toBe('stopped')
  })
})
