import type { Levels, Samples, State, ToMixer } from './protocol.ts'

export class Mixer {
  constructor(numbers: unknown)
  position: number
  mix: Float64Array
  curves: Samples[]
  queue: ToMixer[]
  master: { levels: Levels; latency: number }
  start(part: Pick<State, 'frames' | 'long' | 'sweep'> & { at?: number }): void
  set(track: State['tracks'][number]): void
  apply(budget?: number): { type: 'done'; edit: number; track: string; lead: number }[]
  premix(wanted: number): number
  render(out: Float32Array, count: number): void
}
