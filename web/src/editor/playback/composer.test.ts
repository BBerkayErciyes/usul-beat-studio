import { beforeEach, expect, test } from 'vitest'
import type { Note, Song } from '../song.ts'
import { Composer } from './composer.ts'
import type { Answer, Ask, FromComposer, ToMixer } from './protocol.ts'

const LONG = 5000
type Tracks = Record<string, Note[]>
const songOf = (tracks: Tracks) => ({ song: { parts: [{ sounds: {}, colour: '', switched: false, tracks }] } }) as unknown as Song
const hit = (tick: number, velocity = 100, lane = 'kick'): Note => [tick, 60, 0, velocity, lane, false, 0]
const tone = (tick: number, pitch: number): Note => [tick, 240, pitch, 100, '', false, 0]

const track = (sums: boolean) => ({ sums, duckedBy: null, gain: 1, filters: [], swept: false })
const ABOUT = {
  perTick: 60 / 140 / 480,
  frames: 4000,
  long: LONG,
  sweep: null,
  hits: { closed_hat: 1000 },
  tracks: { kick: track(true), lead: track(true), pad: track(false) },
}
let asked: { ask: Ask; answer: () => void }[]
let mixed: ToMixer[]
let told: FromComposer[]
let composer: Composer
const first: Tracks = { kick: [hit(0), hit(480)], lead: [tone(0, 60)], pad: [tone(0, 48)] }

function answerTo(ask: Ask): Answer {
  if (ask.method === 'describe') return JSON.stringify(ABOUT)
  if (ask.method === 'level') return JSON.stringify({ drive: ask.exact ? 2 : 1, trim: 1 })
  if (ask.method === 'whole') {
    const ducking = ask.track === 'pad' ? [{ depth_db: 3, hold: 0.01, release: 0.02 }] : []
    return { samples: new Float32Array(2 * LONG), ducking, gain: 0.5 }
  }
  return ask.method === 'voice' ? new Float32Array(200) : null
}
const settle = () => new Promise((resolve) => setTimeout(resolve))
/** Answers everything that is asked, also what follows from it. */
async function work() {
  await settle()
  while (asked.length > 0) {
    asked.shift()!.answer()
    await settle()
  }
}
const types = () => mixed.map(({ type }) => type)
const ways = () => told.flatMap((message) => (message.type === 'planned' ? [message.ways] : [])).at(-1)

beforeEach(async () => {
  ;[asked, mixed, told] = [[], [], []]
  composer = new Composer(
    (ask) => new Promise((resolve) => asked.push({ ask, answer: () => resolve(answerTo(ask)) })),
    (message) => mixed.push(message),
    (message) => told.push(message),
  )
  void composer.show(songOf(first), 0)
  await work()
})

test('a part plays before its single sounds are there, and gets the exact level last', () => {
  expect(told.map(({ type }) => type)).toEqual(['playable', 'complete'])
  expect(types().slice(0, 3)).toEqual(['start', 'levels', 'set'])
  expect(mixed.at(-1)).toEqual({ type: 'levels', levels: { drive: 2, trim: 1 } })
  // Two kicks are one sound, the pad has none.
  expect(told.at(-1)).toMatchObject({ kept: { sounds: 2 } })
})

test('a kick that moves needs no engine, and moves the ducking with it', async () => {
  mixed.length = 0
  composer.edit(1, songOf({ ...first, kick: [hit(0), hit(600)] }))
  expect(ways()).toEqual({ kick: 'known' })
  await settle()
  expect(asked).toEqual([])
  expect(types()).toEqual(['curve', 'curve', 'add', 'add', 'done'])
})

test('a new pitch waits for its sound, and until then the old one stays', async () => {
  mixed.length = 0
  composer.edit(1, songOf({ ...first, lead: [tone(0, 64)] }))
  expect(ways()).toEqual({ lead: 'new' })
  await settle()
  expect(mixed).toEqual([])
  await work()
  expect(mixed.map((change) => (change.type === 'add' ? Math.sign(change.factor) : change.type))).toEqual([-1, 1, 'done'])
})

test('a kick does not wait for a pad, and only the last pad is heard', async () => {
  const [second, third, kick] = [[tone(0, 50)], [tone(0, 52)], [hit(0)]]
  composer.edit(1, songOf({ ...first, pad: second }))
  await settle()
  mixed.length = 0
  composer.edit(2, songOf({ ...first, pad: second, kick }))
  composer.edit(3, songOf({ ...first, pad: third, kick }))
  await settle()
  expect(mixed.at(-1)).toEqual({ type: 'done', edit: 2, track: 'kick' })
  mixed.length = 0
  await work()
  expect(mixed.map((change) => (change.type === 'done' ? change.edit : change.type))).toEqual(['set', 1, 3])
})

test('a track that the part did not have is made as a whole', async () => {
  composer.edit(1, songOf({ ...first, percussion: [hit(0, 100, 'rim')] }))
  expect(ways()).toEqual({ percussion: 'whole' })
  mixed.length = 0
  await work()
  expect(types()).toEqual(['set', 'done'])
})
