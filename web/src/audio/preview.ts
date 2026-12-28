import { controlOf, positionOf, semitonesOf, sortEvents, type Edit, type Mix } from '../beat/edit.ts'
import { TICKS_PER_QUARTER } from '../beat/timeline.ts'
import { DARBUKA, type Stroke } from '../beat/pattern.ts'
import { presetInUse, type MixPreset, type Shelf, type Tail } from '../beat/preset.ts'
import { highShelf, shorterTail } from './filters.ts'
import type { Kit } from './kit.ts'
import { SAMPLE_RATE } from './loopPlayer.ts'
import { tuned } from './pitch.ts'
import { inTurn, withoutRepeats } from './takes.ts'

/** -1 dBFS, the peak of every WAV file of the worker. */
const PEAK = 10 ** (-1 / 20)

const MAX_BUFFERS = 200

/** Length of the loop in ticks and frames, and the tempo of the MIDI file. */
export type Timing = { ticks: number; frames: number; microsecondsPerQuarter: number }

/** One sound in the loop. */
export type Hit = { stroke: Stroke; layer: number; take: number; frame: number; gain: number; voice: Voice }

/** The frame of a tick, rounded like Python: a half goes to the even number. */
export function frameOf(tick: number, microsecondsPerQuarter: number): number {
  // Whole numbers below 2^53, so the remainder is exact.
  const product = tick * microsecondsPerQuarter * SAMPLE_RATE
  const divisor = TICKS_PER_QUARTER * 1_000_000
  const whole = Math.floor(product / divisor)
  const twice = 2 * (product - whole * divisor)
  return twice > divisor || (twice === divisor && whole % 2 === 1) ? whole + 1 : whole
}

/** Everything that changes a take, from the preset and the controls together. */
export type Voice = { gainDb: number; semitones: number; shelf?: Shelf | null; tail?: Tail | null }

/** `preset` is the one of the beat. It counts only while `presetInUse` returns it. */
export function voiceOf(kit: Kit, mix: Mix, preset: MixPreset | null, stroke: Stroke): Voice {
  const own = preset?.strokes.find((each) => each.stroke === stroke)
  const common = (DARBUKA as readonly Stroke[]).includes(stroke) ? (preset?.darbukaSemitones ?? 0) : 0
  return {
    gainDb: (kit.sounds.get(stroke)?.gainDb ?? 0) + (own?.gainDb ?? 0) + controlOf(mix, stroke).gainDb,
    semitones: semitonesOf(mix, stroke) + common,
    shelf: own?.shelf,
    tail: own?.tail,
  }
}

export function gainOf({ gainDb }: Voice, velocity: number): number {
  return (velocity / 127) ** 2 * 10 ** (gainDb / 20)
}

export function layerFor(kit: Kit, stroke: Stroke, velocity: number): number {
  return kit.sounds.get(stroke)!.layers.findIndex(({ maxVelocity }) => velocity <= maxVelocity)
}

/** Every sound of the loop, by the rules of worker/src/usul_worker/sampler.py. */
export function planHits(
  edit: Pick<Edit, 'events' | 'mix'>,
  kit: Kit,
  { ticks, frames, microsecondsPerQuarter }: Timing,
  preset: MixPreset | null = null,
): Hit[] {
  const used = presetInUse(preset, edit)
  const heard = sortEvents(edit.events)
    .filter(({ stroke }) => !controlOf(edit.mix, stroke).muted && kit.sounds.has(stroke))
    .map((event) => ({ ...event, tick: positionOf(event, ticks) }))
    .sort((a, b) => a.tick - b.tick)
  const strokes = new Map(
    [...new Set(heard.map(({ stroke }) => stroke))].map((stroke) => {
      const { layers, onsetFrames } = kit.sounds.get(stroke)!
      const wanted = heard
        .filter((event) => event.stroke === stroke)
        .map(({ velocity }) => layerFor(kit, stroke, velocity))
      const choices =
        kit.format === 1
          ? inTurn(wanted, layers.map(({ takes }) => takes.length))
          : withoutRepeats(wanted, layers.map(({ recordings }) => recordings))
      const voice = voiceOf(kit, edit.mix, used, stroke)
      const onset = Math.floor(onsetFrames / 2 ** (voice.semitones / 12) + 0.5)
      return [stroke, { voice, onset, choices: choices.values() }] as const
    }),
  )
  return heard.map(({ stroke, velocity, tick }) => {
    const { voice, onset, choices } = strokes.get(stroke)!
    const [layer, take] = choices.next().value!
    // A sound that starts before the loop starts at its end.
    const frame = (frameOf(tick, microsecondsPerQuarter) - onset + frames) % frames
    return { stroke, layer, take, frame, gain: gainOf(voice, velocity), voice }
  })
}

/** Tuned, filtered and panned takes as audio buffers. Changing the volume or a stroke does not make them again. */
export class TakeBuffers {
  readonly #kit: Kit
  readonly #buffers = new Map<string, AudioBuffer>()

  constructor(kit: Kit) {
    this.#kit = kit
  }

  get({ stroke, layer, take, voice }: Pick<Hit, 'stroke' | 'layer' | 'take' | 'voice'>): AudioBuffer {
    const { semitones, shelf, tail } = voice
    const key = JSON.stringify([stroke, layer, take, semitones, shelf, tail])
    const known = this.#buffers.get(key)
    if (known) return known
    const sound = this.#kit.sounds.get(stroke)!
    // Constant power panning. The centre is 1 on both sides.
    const angle = ((sound.pan + 1) * Math.PI) / 4
    const sides = [Math.cos(angle) * Math.SQRT2, Math.sin(angle) * Math.SQRT2]
    const channels = sound.layers[layer].takes[take].map((channel, side) => {
      let samples = tuned(channel, semitones)
      if (shelf) samples = highShelf(samples, shelf)
      if (tail) samples = shorterTail(samples, tail)
      return samples.map((sample) => sample * sides[side])
    })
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
  preset: MixPreset | null,
  solo: ReadonlySet<Stroke> = new Set(),
): Promise<Preview> {
  const hits = planHits(edit, kit, timing, preset)
  const render = async (chosen: readonly Hit[]): Promise<AudioBuffer> => {
    const context = new OfflineAudioContext(2, timing.frames, SAMPLE_RATE)
    for (const hit of chosen) {
      const buffer = takes.get(hit)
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
