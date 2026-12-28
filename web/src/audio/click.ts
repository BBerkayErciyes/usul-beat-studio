import type { Timeline } from '../beat/timeline.ts'
import { SAMPLE_RATE } from './loopPlayer.ts'
import { frameOf, type Timing } from './preview.ts'

/** Frequency in Hz and level, half as loud as in worker/src/usul_worker/click.py, because a beat plays along. */
const LEVELS = { bar: [2000, 0.45], group: [1500, 0.3], beat: [1000, 0.15] } as const
const SECONDS = 0.03

export type Click = { tick: number; level: keyof typeof LEVELS }

/** One click for each beat of a bar, louder at the start of a group. */
export function clicksOfBar({ meter, ticksPerBeat, groups }: Timeline): Click[] {
  return Array.from({ length: meter[0] }, (_, beat) => {
    const tick = beat * ticksPerBeat
    const isGroup = groups.some(({ start }) => start === tick)
    return { tick, level: beat === 0 ? 'bar' : isGroup ? 'group' : 'beat' }
  })
}

export function clickSamples(level: Click['level']): Float32Array<ArrayBuffer> {
  const [frequency, peak] = LEVELS[level]
  return Float32Array.from({ length: Math.round(SECONDS * SAMPLE_RATE) }, (_, i) => {
    const time = i / SAMPLE_RATE
    return peak * Math.cos(2 * Math.PI * frequency * time) * Math.exp(-time / 0.008) * (1 - time / SECONDS)
  })
}

function bufferOf(samples: Float32Array<ArrayBuffer>): AudioBuffer {
  const buffer = new AudioBuffer({ length: samples.length, numberOfChannels: 1, sampleRate: SAMPLE_RATE })
  buffer.copyToChannel(samples, 0)
  return buffer
}

export const clickBuffer = (level: Click['level']) => bufferOf(clickSamples(level))

export type CountIn = {
  /** Length of the bar before the loop starts. */
  seconds: number
  /** Clicks of that bar and when they sound. */
  clicks: readonly { at: number; buffer: AudioBuffer }[]
  /** Clicks for the whole beat. As long as the loop, so both stay together. */
  loop: AudioBuffer
}

export function createCountIn(timeline: Timeline, timing: Timing): CountIn {
  const bar = clicksOfBar(timeline)
  const samples = new Float32Array(timing.frames)
  for (let start = 0; start < timing.ticks; start += timeline.ticksPerBar) {
    for (const { tick, level } of bar) {
      samples.set(clickSamples(level), frameOf(start + tick, timing.microsecondsPerQuarter))
    }
  }
  const seconds = (tick: number) => frameOf(tick, timing.microsecondsPerQuarter) / SAMPLE_RATE
  return {
    seconds: seconds(timeline.ticksPerBar),
    clicks: bar.map(({ tick, level }) => ({ at: seconds(tick), buffer: clickBuffer(level) })),
    loop: bufferOf(samples),
  }
}
