import type { DrumSource, Tempo } from '../api/beatApi.ts'

/**
 * The first values of the form. This is the only place to tune them. Limits come from the backend, and so do the
 * default kit and mix preset (sound/catalog.yaml).
 */
export const DEFAULTS = {
  usulId: 'roman-9-8-2223',
  density: 0.5,
  variation: 0.4,
  groove: 0.5,
  /** Who writes the drum kit of a 4/4 beat, and the style that "learned" starts with. */
  drums: 'trap' as DrumSource,
  drumStyle: 'rock',
  /** A rhythm that is not listed starts in the middle of its range. */
  tempo: {
    'roman-9-8-2223': { bpm: 110, unit: 'quarter' },
    'darbuka-4-4-maqsum': { bpm: 95, unit: 'quarter' },
  } as Readonly<Record<string, Tempo>>,
  volume: 0.8,
  /** Keys by their place on the keyboard, and the switches for recording. */
  playing: {
    keys: {
      dum: 'KeyF',
      tek: 'KeyJ',
      ka: 'KeyK',
      kick: 'KeyA',
      snare: 'KeyL',
      clap: 'KeyS',
      closed_hat: 'KeyD',
      open_hat: 'KeyG',
    },
    click: true,
    quantize: true,
  },
}
