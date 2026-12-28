import type { BeatRequest, Job, Tempo, TempoUnit, Usul } from '../api/beatApi.ts'
import { LIMITS } from '../api/limits.ts'
import type { Kits } from '../beat/preset.ts'
import { DEFAULTS } from './defaults.ts'

/** The form. Numbers that are typed stay text until they are sent. */
export type Settings = {
  usulId: string
  bpm: string
  unit: TempoUnit
  density: number
  variation: number
  groove: number
  /** Null: the default of the server. */
  kit: string | null
  /** Without it every beat gets a new seed. */
  seedLocked: boolean
  seed: string
}

export type InvalidField = 'bpm' | 'seed'

const EIGHTHS: Record<TempoUnit, number> = { quarter: 2, eighth: 1 }

function convert(bpm: number, from: TempoUnit, to: TempoUnit): number {
  return (bpm * EIGHTHS[from]) / EIGHTHS[to]
}

export function quartersPerMinute(tempo: Tempo): number {
  return convert(tempo.bpm, tempo.unit, 'quarter')
}

/** The tempo range of a rhythm in the chosen unit. */
export function tempoRange({ tempo }: Usul, unit: TempoUnit): { min: number; max: number } {
  return {
    min: Math.ceil(convert(tempo.min, tempo.unit, unit)),
    max: Math.floor(convert(tempo.max, tempo.unit, unit)),
  }
}

function defaultTempo(usul: Usul): Tempo {
  const { min, max, unit } = usul.tempo
  return DEFAULTS.tempo[usul.id] ?? { bpm: Math.round((min + max) / 2), unit }
}

export function initialSettings(usuls: readonly Usul[]): Settings {
  const usul = usuls.find((each) => each.id === DEFAULTS.usulId) ?? usuls[0]
  const { density, variation, groove } = DEFAULTS
  const { bpm, unit } = defaultTempo(usul)
  return {
    usulId: usul.id,
    bpm: String(bpm),
    unit,
    density,
    variation,
    groove,
    kit: null,
    seedLocked: false,
    seed: '',
  }
}

/** Another rhythm brings its own tempo. Everything else stays. */
export function withUsul(settings: Settings, usul: Usul): Settings {
  const { bpm, unit } = defaultTempo(usul)
  return { ...settings, usulId: usul.id, bpm: String(bpm), unit }
}

/** The beat keeps its speed: 110 quarter notes become 220 eighth notes. */
export function withUnit(settings: Settings, unit: TempoUnit): Settings {
  const bpm = wholeNumber(settings.bpm)
  const converted = bpm === undefined ? settings.bpm : String(Math.round(convert(bpm, settings.unit, unit)))
  return { ...settings, unit, bpm: converted }
}

export function withLockedSeed(settings: Settings, seed: number): Settings {
  return { ...settings, seedLocked: true, seed: String(seed) }
}

/** Reuses an earlier beat. The seed is not part of it, "Keep this seed" does that. */
export function withJob(settings: Settings, job: Job, kits: Kits | undefined): Settings {
  const { usulId, tempo, density, variation, groove } = job
  const kit = offered(job, kits)
  return { ...settings, usulId, bpm: String(tempo.bpm), unit: tempo.unit, density, variation, groove, kit }
}

/** The kit of a beat, or null for the default if new beats cannot have it. */
function offered({ kit }: Job, kits: Kits | undefined): string | null {
  return kits?.kits.some((each) => each.id === kit && each.offered) ? kit : null
}

export function invalidFields(settings: Settings, usul: Usul): InvalidField[] {
  const invalid: InvalidField[] = []
  if (!isWithin(settings.bpm, tempoRange(usul, settings.unit))) invalid.push('bpm')
  if (settings.seedLocked && !isWithin(settings.seed, LIMITS.seed)) invalid.push('seed')
  return invalid
}

export function toRequest(settings: Settings): BeatRequest {
  const { usulId, bpm, unit, density, variation, groove, kit, seedLocked, seed } = settings
  return {
    usulId,
    tempo: { bpm: Number(bpm), unit },
    density,
    variation,
    groove,
    ...(kit !== null && { kit }),
    ...(seedLocked && { seed: Number(seed) }),
  }
}

/** The settings of a beat for another take, without its seed. With `sameSeed` it is an exact repeat. */
export function requestOf(
  job: Job,
  { sameSeed }: { sameSeed: boolean },
  kits: Kits | undefined,
): BeatRequest {
  const { usulId, tempo, density, variation, groove, seed } = job
  const kit = offered(job, kits)
  return {
    usulId,
    tempo,
    density,
    variation,
    groove,
    ...(kit !== null && { kit }),
    ...(sameSeed && { seed }),
  }
}

function wholeNumber(text: string): number | undefined {
  return /^\d+$/.test(text.trim()) ? Number(text) : undefined
}

function isWithin(text: string, { min, max }: { min: number; max: number }): boolean {
  const number = wholeNumber(text)
  return number !== undefined && number >= min && number <= max
}
