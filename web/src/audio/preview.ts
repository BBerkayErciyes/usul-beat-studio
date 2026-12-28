import { controlOf, positionOf, semitonesOf, sortEvents, type Edit, type Mix } from '../beat/edit.ts'
import { TICKS_PER_QUARTER } from '../beat/timeline.ts'
import type { Stroke } from '../beat/pattern.ts'
import type { Kit } from './kit.ts'
import { SAMPLE_RATE } from './loopPlayer.ts'
import { tuned } from './pitch.ts'

/** -1 dBFS, the peak of every WAV file of the worker. */
const PEAK = 10 ** (-1 / 20)

const MAX_BUFFERS = 200

/** Length of the loop in ticks and frames, and the tempo of the MIDI file. */
export type Timing = { ticks: number; frames: number; microsecondsPerQuarter: number }

/** One sound in the loop. */
export type Hit = { stroke: Stroke; layer: number; take: number; frame: number; gain: number }

/** The frame of a tick, rounded like Python: a half goes to the even number. */
export function frameOf(tick: number, microsecondsPerQuarter: number): number {
  // Whole numbers below 2^53, so the remainder is exact.
  const product = tick * microsecondsPerQuarter * SAMPLE_RATE
  const divisor = TICKS_PER_QUARTER * 1_000_000
  const whole = Math.floor(product / divisor)
  const twice = 2 * (product - whole * divisor)
  return twice > divisor || (twice === divisor && whole % 2 === 1) ? whole + 1 : whole
}

export function gainOf(kit: Kit, mix: Mix, stroke: Stroke, velocity: number): number {
  const level = (kit.sounds.get(stroke)?.gainDb ?? 0) + controlOf(mix, stroke).gainDb
  return (velocity / 127) ** 2 * 10 ** (level / 20)
}

export function layerFor(kit: Kit, stroke: Stroke, velocity: number): number {
  return kit.sounds.get(stroke)!.layers.findIndex(({ maxVelocity }) => velocity <= maxVelocity)
}

/** Every sound of the loop, by the rules of worker/src/usul_worker/sampler.py. */
export function planHits(edit: Edit, kit: Kit, { ticks, microsecondsPerQuarter }: Timing): Hit[] {
  const turns = new Map<string, number>()
  return sortEvents(edit.events)
    .filter(({ stroke }) => !controlOf(edit.mix, stroke).muted && kit.sounds.has(stroke))
    .map((event) => ({ ...event, tick: positionOf(event, ticks) }))
    .sort((a, b) => a.tick - b.tick)
    .map(({ stroke, velocity, tick }) => {
      const layer = layerFor(kit, stroke, velocity)
      const turn = turns.get(`${stroke} ${layer}`) ?? 0
      turns.set(`${stroke} ${layer}`, turn + 1)
      return {
        stroke,
        layer,
        take: turn % kit.sounds.get(stroke)!.layers[layer].takes.length,
        frame: frameOf(tick, microsecondsPerQuarter),
        gain: gainOf(kit, edit.mix, stroke, velocity),
      }
    })
}

/** Tuned and panned takes as audio buffers. Changing the volume or a stroke does not make them again. */
export class TakeBuffers {
  readonly #kit: Kit
  readonly #buffers = new Map<string, AudioBuffer>()

  constructor(kit: Kit) {
    this.#kit = kit
  }

  get({ stroke, layer, take }: Pick<Hit, 'stroke' | 'layer' | 'take'>, semitones: number): AudioBuffer {
    const key = `${stroke} ${layer} ${take} ${semitones}`
    const known = this.#buffers.get(key)
    if (known) return known
    const sound = this.#kit.sounds.get(stroke)!
    // Constant power panning. The centre is 1 on both sides.
    const angle = ((sound.pan + 1) * Math.PI) / 4
    const sides = [Math.cos(angle) * Math.SQRT2, Math.sin(angle) * Math.SQRT2]
    const channels = sound.layers[layer].takes[take].map((channel, side) =>
      tuned(channel, semitones).map((sample) => sample * sides[side]),
    )
    const buffer = new AudioBuffer({ length: channels[0].length, numberOfChannels: 2, sampleRate: SAMPLE_RATE })
    channels.forEach((channel, side) => buffer.copyToChannel(channel, side))
    // A moved tuning slider makes new ones at every step.
    if (this.#buffers.size >= MAX_BUFFERS) this.#buffers.clear()
    this.#buffers.set(key, buffer)
    return buffer
  }
}

export type Preview = {
  /** What is in the loop. */
  edit: Edit
  buffer: AudioBuffer
  /** What the whole mix was multiplied with to reach its peak. A single sound needs it to be as loud. */
  scale: number
}

/**
 * Renders the loop like the worker. With `solo` only these strokes are heard, as loud as they are in the mix.
 */
export async function renderPreview(
  edit: Edit,
  kit: Kit,
  takes: TakeBuffers,
  timing: Timing,
  solo: ReadonlySet<Stroke> = new Set(),
): Promise<Preview> {
  const hits = planHits(edit, kit, timing)
  const render = async (chosen: readonly Hit[]): Promise<AudioBuffer> => {
    const context = new OfflineAudioContext(2, timing.frames, SAMPLE_RATE)
    for (const hit of chosen) {
      const buffer = takes.get(hit, semitonesOf(edit.mix, hit.stroke))
      const gain = context.createGain()
      gain.gain.value = hit.gain
      gain.connect(context.destination)
      // What passes the end of the loop continues at its beginning.
      for (let start = hit.frame; start > -buffer.length; start -= timing.frames) {
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(gain)
        source.start(Math.max(0, start) / SAMPLE_RATE, Math.max(0, -start) / SAMPLE_RATE)
      }
    }
    return context.startRendering()
  }

  const full = await render(hits)
  const peak = peakOf(full)
  const scale = peak > 0 ? PEAK / peak : 1
  const buffer = solo.size > 0 ? await render(hits.filter(({ stroke }) => solo.has(stroke))) : full
  for (let side = 0; side < buffer.numberOfChannels; side++) {
    const samples = buffer.getChannelData(side)
    for (let i = 0; i < samples.length; i++) samples[i] *= scale
  }
  return { edit, buffer, scale }
}

function peakOf(buffer: AudioBuffer): number {
  let peak = 0
  for (let side = 0; side < buffer.numberOfChannels; side++) {
    for (const sample of buffer.getChannelData(side)) peak = Math.max(peak, Math.abs(sample))
  }
  return peak
}
