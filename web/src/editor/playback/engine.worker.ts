/// <reference lib="webworker" />
import type { PyCallable, PyProxy } from 'pyodide/ffi'
import { HOME, loadPython } from '../../python/load.ts'
import type { Ducking } from './notes.ts'
import type { Answer, Answered, Ask, Asked, FromEngine, Samples, ToEngine } from './protocol.ts'

/** usul_worker.playback.Playback */
type Playback = PyProxy & {
  open: () => string
  describe: (song: string, index: number) => string
  whole: (song: string, index: number, track: string) => PyProxy
  voice: (index: number, track: string, notes: string, near: string) => PyProxy
  level: (exact: boolean) => string
  forget: () => void
}
let create: PyCallable
let playback: Playback | undefined
const send = (message: FromEngine) => self.postMessage(message)
const fail = (reason: unknown) => send({ type: 'failed', reason: String(reason) })

function plain<T>(proxy: PyProxy): T {
  try {
    return proxy.toJs() as T
  } finally {
    proxy.destroy()
  }
}
const samples = (bytes: Uint8Array): Samples => new Float32Array(bytes.slice().buffer)

function answer(ask: Ask): Answer {
  if (ask.method === 'open') {
    playback?.destroy()
    playback = create(ask.payload) as Playback
    return playback.open()
  }
  const of = playback!
  if (ask.method === 'describe') return of.describe(ask.song, ask.index)
  if (ask.method === 'level') return of.level(ask.exact)
  if (ask.method === 'voice') return samples(plain(of.voice(ask.index, ask.track, ask.notes, ask.near)))
  if (ask.method === 'whole') {
    const [bytes, about] = plain<[Uint8Array, string]>(of.whole(ask.song, ask.index, ask.track))
    return { samples: samples(bytes), ...(JSON.parse(about) as { ducking: Ducking[]; gain: number }) }
  }
  of.forget()
  return null
}

async function start({ files, composer }: ToEngine) {
  const python = await loadPython(files, () => {}, fail)
  create = python.runPython(`
from pathlib import Path
from usul_worker.browser import Generator
Generator(Path("${HOME}/generator.json").read_text(encoding="utf-8"), "${HOME}/sounds").play
`) as PyCallable
  composer.onmessage = ({ data: { id, ask } }: MessageEvent<Asked>) => {
    let result: Answered
    try {
      result = { id, answer: answer(ask) }
    } catch (error) {
      result = { id, error: String(error) }
    }
    const given = 'answer' in result && result.answer !== null && typeof result.answer !== 'string' ? result.answer : undefined
    composer.postMessage(result, given ? [given instanceof Float32Array ? given.buffer : given.samples.buffer] : [])
  }
  const numbers = python.runPython('from usul_worker.playback import master_numbers; master_numbers()') as string
  send({ type: 'ready', numbers })
}

self.onmessage = ({ data }: MessageEvent<ToEngine>) => void start(data).catch(fail)
