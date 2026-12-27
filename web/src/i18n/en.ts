/** The shape of every dictionary. A missing Turkish text is a type error. */
export const en = {
  title: 'Usul beat studio',
  language: 'Language',
  loading: 'Loading',
  tryAgain: 'Try again',

  rhythms: {
    'roman-9-8-2223': { title: 'Roman 9/8', detail: 'Two-dum form' },
    'darbuka-4-4-maqsum': { title: 'Darbuka 4/4', detail: 'Maqsum (düyek) with trap drums' },
  } as Record<string, { title: string; detail: string }>,
  strokes: {
    dum: 'Dum',
    tek: 'Tek',
    ka: 'Ka',
    kick: 'Kick',
    snare: 'Snare',
    clap: 'Clap',
    closed_hat: 'Hat',
    open_hat: 'Open hat',
  },
  notReviewed: 'No musician has reviewed this pattern yet. It is based on published sources.',

  empty: 'Choose the settings and make a beat. Every stroke appears where it is played.',
  places: {
    dum: 'in the middle of the skin',
    tek: 'at the rim',
    ka: 'at the rim, lighter, with the other hand',
  },
  drum: (meter: string, grouping: string) => `One bar of ${meter}, counted in groups of ${grouping}`,

  settings: 'Settings',
  nextBeat: 'Settings for the next beat',
  otherRhythmOpen: (rhythm: string) =>
    `The open beat is still ${rhythm}. This choice is for the next one, make a new beat to hear it.`,
  rhythm: 'Rhythm',
  tempo: 'Tempo',
  tempoUnit: 'Counted note',
  amounts: (density: number, variation: number, groove: number) =>
    `density ${density.toFixed(2)}, variation ${variation.toFixed(2)}, groove ${groove.toFixed(2)}`,
  perMinute: { quarter: 'quarter notes a minute', eighth: 'eighth notes a minute' },
  units: { quarter: 'Quarter', eighth: 'Eighth' },
  range: (min: number, max: number) => `${min} to ${max}`,
  tempoInvalid: (min: number, max: number) => `Enter a whole number from ${min} to ${max}.`,
  density: 'Density',
  densityHint: 'How many light strokes fill the gaps',
  variation: 'Variation',
  variationHint: 'How much the bars differ',
  groove: 'Groove',
  grooveHint: 'How far timing and loudness leave the grid',
  seed: 'Seed',
  lockSeed: 'Lock the seed',
  seedHint: 'Off: every beat gets a new seed.',
  seedInvalid: (max: number) => `Enter a whole number from 0 to ${max}.`,
  make: 'Make beat',
  making: 'Sending',

  states: {
    QUEUED: 'Waiting for its turn',
    GENERATING: 'Writing the pattern',
    RENDERING: 'Rendering the sound',
    COMPLETED: 'Ready',
    FAILED: 'Failed',
  },
  attempt: (attempt: number) => `Attempt ${attempt}. The one before did not finish.`,
  slow: 'This takes longer than usual. The beat keeps its place, and you can find it under recent beats. If nothing happens, check that the worker is running.',
  reconnecting: 'Connection lost. The page reconnects by itself.',

  play: 'Play',
  stop: 'Stop',
  loadingSound: 'Loading the sound',
  volume: 'Volume',
  anotherTake: 'Another take',
  keepSeed: 'Lock this seed',
  seedKept: 'Locked in the settings',
  downloadMidi: 'Download MIDI',
  downloadWav: 'Download WAV',

  grid: 'Eight bars',
  bar: (bar: number) => `Bar ${bar}`,
  fill: 'fill',
  startAt: (bar: number) => `Start at bar ${bar}`,

  recent: 'Recent beats',
  noRecent: 'Your beats will be listed here.',
  open: 'Open',
  reuse: 'Reuse',
  reuseOf: (beat: string) => `Reuse the settings of ${beat}`,

  code: (code: string) => `Code: ${code}`,
  unreachable: {
    title: 'The server does not answer',
    text: 'Check that the backend is running, then try again. Your settings are kept.',
  },
  unknownProblem: {
    title: 'The server could not do that',
    text: 'Try again. If it happens again, look for the code in the log of the backend.',
  },
  /** Problem codes of the API. */
  problems: {
    INVALID_REQUEST: {
      title: 'The server did not accept the settings',
      text: 'Check tempo and seed, then make the beat again.',
    },
    TEMPO_OUT_OF_RANGE: {
      title: 'This tempo is out of range',
      text: 'Choose a tempo inside the range next to the field.',
    },
    UNKNOWN_USUL: {
      title: 'This rhythm is not available any more',
      text: 'Reload the page and choose another one.',
    },
    TOO_MANY_ACTIVE_JOBS: {
      title: 'Too many beats are being made',
      text: 'Wait until one of them is ready, then try again.',
    },
    JOB_NOT_FOUND: {
      title: 'This beat does not exist',
      text: 'Make a new one, or open one from the recent beats.',
    },
    STORAGE_UNAVAILABLE: {
      title: 'The files cannot be read at the moment',
      text: 'Check that the storage is running, then try again. The beat is not lost.',
    },
    SERVICE_UNAVAILABLE: {
      title: 'The server is not ready',
      text: 'Check that the database is running, then try again. Your settings are kept.',
    },
  } as Record<string, { title: string; text: string }>,
  /** Reason codes of a failed job. */
  failures: {
    INVALID_REQUEST: {
      title: 'The worker did not accept this beat',
      text: 'Backend and worker may have different versions. Rebuild both, then try again.',
    },
    UNKNOWN_USUL: {
      title: 'The worker does not know this rhythm',
      text: 'Backend and worker may have different versions. Rebuild both, then try again.',
    },
    MESSAGE_REJECTED: {
      title: 'The worker could not read the request',
      text: 'Backend and worker may have different versions. Rebuild both, then try again.',
    },
    GENERATION_FAILED: {
      title: 'The pattern could not be written',
      text: 'Make another take. It uses the same settings and a new seed.',
    },
    RENDERING_FAILED: {
      title: 'The sound could not be rendered',
      text: 'Make another take. It uses the same settings and a new seed.',
    },
    WORKER_CRASHED: {
      title: 'The worker stopped several times on this beat',
      text: 'Make another take. It uses the same settings and a new seed.',
    },
    STORAGE_FAILED: {
      title: 'The files could not be stored',
      text: 'Check that the storage is running, then try again.',
    },
    TIMED_OUT: {
      title: 'The beat took too long',
      text: 'Check that the worker is running, then try again.',
    },
    INTERNAL_ERROR: {
      title: 'The worker had an internal error',
      text: 'Try again. If it happens again, look into the log of the worker.',
    },
  } as Record<string, { title: string; text: string }>,
  decodeFailed: {
    title: 'This browser cannot play the sound',
    text: 'Download the WAV file and open it in another program.',
  },
  strokesUnreadable: {
    title: 'The strokes cannot be shown',
    text: 'The MIDI file cannot be read. You can still play the beat and download it.',
  },
}

export type Texts = typeof en
