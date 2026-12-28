/** Limits of the delay that a person can set, in milliseconds. */
export const DELAY_LIMITS = { min: -100, max: 300 }
/** The first taps are for finding the beat. */
const IGNORED_CLICKS = 4
const MIN_TAPS = 5
/** A tap further away belongs to no click. */
const MAX_DISTANCE = 0.24

/**
 * How late the taps of a person arrive, in milliseconds, or null without enough usable taps. All times are seconds of
 * the same clock. The median ignores single bad taps.
 */
export function measureDelay(clicks: readonly number[], taps: readonly number[]): number | null {
  const delays = clicks.slice(IGNORED_CLICKS).flatMap((click) => {
    const nearest = taps.reduce<number | null>(
      (best, tap) => (best === null || Math.abs(tap - click) < Math.abs(best - click) ? tap : best),
      null,
    )
    return nearest !== null && Math.abs(nearest - click) <= MAX_DISTANCE ? [nearest - click] : []
  })
  if (delays.length < MIN_TAPS) return null
  delays.sort((a, b) => a - b)
  const middle = delays.length / 2
  const median = (delays[Math.floor(middle)] + delays[Math.ceil(middle) - 1]) / 2
  return clampDelay(median * 1000)
}

export function clampDelay(milliseconds: number): number {
  return Math.round(Math.max(DELAY_LIMITS.min, Math.min(DELAY_LIMITS.max, milliseconds))) || 0
}
