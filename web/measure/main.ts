import type { Job } from '../src/api/beatApi.ts'
import { EditorEngine } from '../src/editor/engine.ts'
import { Playback, type Heard } from '../src/editor/playback/playback.ts'
import type { Kept, Samples } from '../src/editor/playback/protocol.ts'
import type { Song } from '../src/editor/song.ts'
import type { PythonFiles } from '../src/python/load.ts'
import { steps } from './edits.ts'
import { rendered } from './render.ts'

// Driven by run.mjs. Everything that is measured here is described in docs/validation/editor-playback.md.

type Payload = Pick<Job, 'styleId' | 'bpm' | 'key' | 'length' | 'seed' | 'layers'>
export type Edited = { name: string; track: string; isRushed: boolean; heard: Heard }

const seconds = (from: number) => (performance.now() - from) / 1000
const firstHook = (song: Song) => song.song.parts.findIndex(({ name }) => name === 'hook')

async function files(): Promise<PythonFiles> {
  const { python, core } = await (await fetch('engine/engine.json')).json()
  const at = (path: string) => new URL(`engine/${path}`, document.baseURI).href
  return { python: at(python.path), core: at(core), bytes: python.bytes }
}

/** The editor of pull request 26: until its first part could be played. */
async function present(payload: Payload) {
  const started = performance.now()
  const engine = new EditorEngine(await files())
  const { song } = await engine.open(payload as Job, null)
  await engine.part(song, firstHook(song))
  const result = seconds(started)
  engine.dispose()
  return { seconds: result }
}

let context: AudioContext
let playback: Playback
let numbers: string
let song: Song
document.querySelector('button')!.onclick = () => {
  context = new AudioContext({ sampleRate: 44100 })
  void context.resume()
}

async function open(payload: Payload) {
  const started = performance.now()
  playback = new Playback(context)
  numbers = await playback.start(await files())
  const loaded = seconds(started)
  song = (await playback.open(payload)).song
  playback.play(true)
  const opened = seconds(started)
  const kept = await show(firstHook(song))
  return { loaded, opened, playable: opened + kept.playable, complete: opened + kept.complete, kept: kept.kept, hook: firstHook(song), parts: song.song.parts.length }
}

async function show(index: number): Promise<{ playable: number; complete: number; kept: Kept }> {
  const started = performance.now()
  const { playable, complete } = playback.show(song, index)
  await playable
  const first = seconds(started)
  const kept = await complete
  return { playable: first, complete: seconds(started), kept }
}

async function edit(index: number, rounds: number): Promise<Edited[]> {
  const done: Promise<Edited>[] = []
  for (const { isRushed, ...step } of steps(song, index, rounds, 100 + index)) {
    if (!isRushed) await Promise.all(done)
    song = step.song
    done.push(playback.edit(step.song).then((heard) => ({ name: step.name, track: step.track, isRushed, heard })))
  }
  return Promise.all(done)
}

async function save(name: string, samples: Samples): Promise<string> {
  const response = await fetch(`/out/${name}`, { method: 'PUT', body: samples })
  if (!response.ok) throw new Error(`${name} was not saved`)
  return name
}

/** The buffers of the mixer and what it makes of them. With `isPlayed` also what came out of the audio thread. */
async function keep(index: number, isPlayed: boolean) {
  const state = await playback.state()
  const { premix, master, seconds: spent } = rendered(numbers, state)
  let played: number | undefined
  if (isPlayed) {
    const { samples, at } = await playback.record(state.frames)
    let [difference, loudest] = [0, 0]
    for (let k = 0; k < samples.length; k++) {
      const place = (((2 * (at - LATENCY) + k) % master.length) + master.length) % master.length
      difference = Math.max(difference, Math.abs(samples[k] - master[place]))
      loudest = Math.max(loudest, Math.abs(master[place]))
    }
    played = 20 * Math.log10(Math.max(difference, 1e-12) / loudest)
  }
  const tracks: Record<string, string> = {}
  for (const { track, samples } of state.tracks) tracks[track] = await save(`${index}-${track}.f32`, samples)
  return {
    index,
    levels: state.levels,
    premix: await save(`${index}.premix.f32`, premix),
    master: await save(`${index}.master.f32`, master),
    tracks,
    played,
    mixer: spent / (state.frames / 44100),
  }
}
/** Frames that the master holds back: its filters between the samples and the limiter that looks ahead. */
const LATENCY = 64 + 175

export type Measure = typeof measure
const measure = { present, open, show, edit, keep, song: () => song, clock: () => context.state }
Object.assign(window, { measure })
