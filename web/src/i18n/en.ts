/** The shape of every dictionary. A missing Turkish text is a type error. */
export const en = {
  title: 'Usul beat studio',
  language: 'Language',
  loading: 'Loading',
  tryAgain: 'Try again',

  rhythms: {
    'roman-9-8-2223': { title: 'Roman 9/8', detail: 'Two-dum form' },
    'darbuka-4-4-maqsum': { title: 'Darbuka 4/4', detail: 'Maqsum (düyek) with drums' },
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
  kit: 'Darbuka',
  drums: 'Drums',
  drumSources: { trap: 'Trap', learned: 'Learned (experimental)' },
  drumStyle: 'Style of the learned drums',
  drumStyles: { rock: 'Rock', funk: 'Funk', hiphop: 'Hip-hop' } as Readonly<Record<string, string>>,
  drumAttribution: 'Model trained on the Groove MIDI Dataset by Google, CC BY 4.0',
  /** By the ids of sound/catalog.yaml. */
  kits: {
    'darbuka-dry': 'Dry darbuka',
    'darbuka-deep': 'Deep darbuka',
    'synth-metal': 'Electronic',
    'synth-basic': 'Earlier sound',
  } as Readonly<Record<string, string>>,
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

  edited: 'Edited',
  openParent: 'Open the original',
  downloadNote:
    'The MIDI file has the notes only. Volume and tuning are in the WAV file. Muted instruments are in neither.',
  editFailed: 'Your changes are stored. Try again to render them.',
  edit: {
    open: 'Edit',
    title: (rhythm: string) => `Edit ${rhythm}`,
    intro: (seed: number) =>
      `The beat with seed ${seed} stays as it is. Your version is saved as a new beat with its own files.`,
    tooOld:
      'This beat cannot be edited, because it was made before strokes were stored. Its settings and its seed give the same beat again.',
    otherVersion: 'This beat cannot be edited, because an older version of the generator made it.',
    changes: 'Changes',
    undo: 'Undo',
    redo: 'Redo',
    original: 'Back to original',
    save: 'Save as new beat',
    close: 'Close',
    leaveTitle: 'Leave without saving?',
    leaveText: 'Your changes are only on this page. They are lost when you leave.',
    stay: 'Keep editing',
    discard: 'Discard changes',
    noPreview: 'You hear the beat without your changes',
    patternChanged: (count: number) =>
      count === 1
        ? 'A main stroke of the usul is missing, so the basic pattern has changed.'
        : `${count} main strokes of the usul are missing, so the basic pattern has changed.`,
    silent: 'Nothing can be heard. Add a stroke or turn an instrument on before you save.',
    tool: 'What a click does',
    tools: { strokes: 'Add and remove', strength: 'Strength' },
    toolHints: {
      strokes: 'Shift and click adds a strong stroke.',
      strength: 'Click a stroke: soft, normal, strong.',
    },
    strengths: { soft: 'soft', normal: 'normal', strong: 'strong' },
    grid: 'Strokes',
    cell: (stroke: string, bar: number, beat: string, strength?: string) =>
      `${stroke}, bar ${bar}, beat ${beat}${strength ? `, ${strength}` : ''}`,
    panel: 'Sound and keys',
  },

  playing: {
    panel: 'Recording',
    record: 'Record',
    stopRecording: 'Stop recording',
    recording: 'Recording',
    stepMode: (key: string) => `Step mode (${key})`,
    quantize: 'Snap recorded hits to the grid',
    click: 'Click while recording',
    shortcuts: 'Shortcuts',
    keys: 'Keys',
    keysHint: 'Press a key to play its instrument. To change it, choose it here and press another one.',
    pressKey: 'Press a key',
    keyTaken: (stroke: string) => `This key already plays: ${stroke}.`,
    keyRefused: 'This key has another meaning or cannot be used. Press another one, or Escape to keep the old one.',
    resetKeys: 'Reset keys',
    delay: 'Delay of my hits, in ms',
    delayHint: 'Is taken away from recorded hits. Measure it when they arrive late, for example with wireless headphones.',
    measure: 'Measure',
    help: {
      space: 'Space',
      play: 'play and stop',
      record: 'record and stop recording',
      escape: 'stop recording',
      step: 'step mode: keys add and remove strokes at the cursor',
      arrows: 'move the cursor in the grid',
      enter: 'add or remove the stroke at the cursor',
      strengths: 'soft, normal, strong at the cursor',
      strong: 'Shift with the key of an instrument is a strong hit.',
    },
    calibration: {
      title: 'Measure the delay',
      intro: 'You hear 12 clicks. Tap along with any key, or on the field that appears.',
      start: 'Start',
      tap: 'Tap along with the click',
      taps: (count: number) => (count === 1 ? '1 tap' : `${count} taps`),
      failed: 'There were too few taps near the clicks. Turn the volume up and try again.',
      result: (delay: number) =>
        delay === 0
          ? 'Your taps arrive exactly on the click.'
          : `Your taps arrive ${Math.abs(delay)} ms ${delay > 0 ? 'after' : 'before'} the click.`,
      use: (delay: number) => `Use ${delay} ms`,
      again: 'Try again',
    },
  },
  sound: {
    listening: 'Listening volume',
    title: 'Sound',
    hint: 'Volume, tuning and mute are saved with the beat. Solo is only for listening. A double click sets a slider to 0.',
    darbuka: 'Darbuka tuning',
    volume: 'Volume',
    tuning: 'Tuning',
    semitones: 'semitones',
    mute: 'Mute',
    solo: 'Solo',
  },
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
    INVALID_EDIT: {
      title: 'The server did not accept the changes',
      text: 'Undo the last change, then save again. The page and the server may have different versions.',
    },
    MODEL_VERSION_CHANGED: {
      title: 'This beat cannot be edited any more',
      text: 'Another version of the generator is in use now. Make a new beat and edit that one.',
    },
    KIT_NOT_FOUND: {
      title: 'The sounds of this beat are missing',
      text: 'You can still change strokes and save. The saved beat has the right sound.',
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
  fileUnreadable: {
    title: 'The strokes cannot be edited',
    text: 'The data file of the beat cannot be read. You can still play the beat and download it.',
  },
  strokesUnreadable: {
    title: 'The strokes cannot be shown',
    text: 'The MIDI file cannot be read. You can still play the beat and download it.',
  },
}

export type Texts = typeof en
