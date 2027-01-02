/** The notes of a song, as in beat.render.requested.v4, and what an edit does with them. Nothing here changes in place. */

/** Tick, length, pitch, velocity, lane, slide, tune. */
export type Note = readonly [number, number, number, number, string, boolean, number]
export type Tracks = Readonly<Record<string, readonly Note[]>>
export type Part = Readonly<{
  name: string
  bars: number
  /** Sounds that lead into the part and out of it. Some names at the end stand for drums. */
  start: readonly string[]
  end: readonly string[]
  /** Bars inside the part that open with a cymbal. */
  crashBars: readonly number[]
  switched: boolean
  /** Which part of a step every second step comes later. */
  swing: number
  /** Ticks behind the beat, by track. */
  late: Readonly<Record<string, number>>
  /** The sound of each instrument, by its kind. */
  sounds: Readonly<Record<string, string>>
  tracks: Tracks
  // The rest is given back as it came.
  [field: string]: unknown
}>
export type Gains = Readonly<{ main: Readonly<Record<string, number>>; switch: Readonly<Record<string, number>> }>
export type Parts = Readonly<{ gains: Gains; parts: readonly Part[] }>
export type Song = Readonly<{
  formatVersion: 1
  beat: Readonly<{ bpm: number; tonic: number; [field: string]: unknown }>
  pad: string
  song: Parts
  loop: Parts | null
}>

export const BEAT = 480
export const BAR = 4 * BEAT
export const STEP = BEAT / 4
export const BASS = '808'
export const MAX_NOTES = 10_000
const VELOCITY = 100
const HIT = 60
const LANE_TRACKS = { kick: 'kick', snare: 'snare', clap: 'snare', closed_hat: 'hats', open_hat: 'hats' } as const
/** The drum tracks as one instrument of the page. */
export const DRUMS = 'drums'
export const DRUM_TRACKS = ['kick', 'snare', 'hats', 'percussion']
export const LANES = Object.keys(LANE_TRACKS)

export type Lane = { lane: string; track: string }
/** Every track is changed alone, or everywhere where the same bars stand. */
export type Scope = 'every' | 'one'

export const ticksOf = (part: Part) => part.bars * BAR
export const notesOf = (part: Part, track: string) => part.tracks[track] ?? []
export const laneNotes = (part: Part, { lane, track }: Lane) => notesOf(part, track).filter((note) => note[4] === lane)

/** The rows for a part. Percussion has the instruments that the song has somewhere. */
export function lanesOf(song: Song, part: Part): Lane[] {
  const others = new Set(
    song.song.parts
      .filter(({ switched }) => switched === part.switched)
      .flatMap((each) => notesOf(each, 'percussion').map((note) => note[4])),
  )
  return [
    ...Object.entries(LANE_TRACKS).map(([lane, track]) => ({ lane, track })),
    ...[...others].sort().map((lane) => ({ lane, track: 'percussion' })),
  ]
}

const familyOf = (part: Part) => `${part.name.split('_')[0]}:${part.switched}`

/** The parts with the same name as this one, itself included. */
export function family(song: Song, index: number): number[] {
  const name = familyOf(song.song.parts[index])
  return song.song.parts.flatMap((part, at) => (familyOf(part) === name ? [at] : []))
}

const firstHook = (song: Song) => song.song.parts.findIndex(({ name }) => name === 'hook')

const byTime = (a: Note, b: Note) => a[0] - b[0]
const byLane = (a: Note, b: Note) => byTime(a, b) || a[4].localeCompare(b[4])
const equal = (a: readonly Note[], b: readonly Note[]) =>
  a.every((note, index) => note.every((value, field) => value === b[index][field]))
/** The order of hits at the same time does not matter. */
const same = (a: readonly Note[], b: readonly Note[]) =>
  a === b || (a.length === b.length && (equal(a, b) || equal([...a].sort(byLane), [...b].sort(byLane))))
const barOf = (notes: readonly Note[], bar: number) => notes.filter(([tick]) => Math.floor(tick / BAR) === bar)

/** One 808 note at a time, and a slide only where the note before ends. Notes that fit already stay as they are. */
export function monophonic(notes: readonly Note[]): Note[] {
  const ordered = [...new Map(notes.map((note) => [note[0], note])).values()].sort(byTime)
  return ordered.map((note, index) => {
    const next = ordered[index + 1]?.[0] ?? Infinity
    const before = ordered[index - 1]
    const length = Math.min(note[1], next - note[0])
    const slides = note[5] && before !== undefined && before[0] + before[1] >= note[0]
    return length === note[1] && slides === note[5] ? note : with_(note, { length, slides })
  })
}

type Changes = { tick?: number; length?: number; pitch?: number; velocity?: number; slides?: boolean }
export const with_ = (note: Note, changes: Changes): Note => [
  changes.tick ?? note[0],
  changes.length ?? note[1],
  changes.pitch ?? note[2],
  changes.velocity ?? note[3],
  note[4],
  changes.slides ?? note[5],
  note[6],
]

function withNotes(part: Part, track: string, notes: readonly Note[]): Part {
  const inside = notes.filter(([tick]) => tick >= 0 && tick < ticksOf(part))
  const ordered = track === BASS ? monophonic(inside) : [...inside].sort(byTime)
  if (same(ordered, notesOf(part, track))) return part
  return { ...part, tracks: { ...part.tracks, [track]: ordered } }
}

/** The bars that are new in `after`, for a part that had the same ones. */
function followed(part: Part, track: string, before: readonly Note[], after: readonly Note[], bars: number): Part {
  const own = notesOf(part, track)
  let next = own
  for (let bar = 0; bar < Math.min(bars, part.bars); bar++) {
    const old = barOf(before, bar)
    const changed = barOf(after, bar)
    if (same(old, changed) || !same(old, barOf(own, bar))) continue
    next = [...next.filter(([tick]) => Math.floor(tick / BAR) !== bar), ...changed]
  }
  return next === own ? part : withNotes(part, track, next)
}

/**
 * Gives a track of a part new notes. With `every`, the parts of the same name get each changed bar that was equal
 * before. The loop next to a song is its first hook, and follows it.
 */
export function edit(song: Song, index: number, track: string, notes: readonly Note[], scope: Scope): Song {
  const part = song.song.parts[index]
  const changed = withNotes(part, track, notes)
  if (changed === part) return song
  const before = notesOf(part, track)
  const after = notesOf(changed, track)
  const follow = (other: Part) => followed(other, track, before, after, part.bars)
  const others = new Set(scope === 'every' ? family(song, index) : [])
  const parts = song.song.parts.map((each, at) => (at === index ? changed : others.has(at) ? follow(each) : each))
  const isHeardInLoop = index === firstHook(song) || others.has(firstHook(song))
  return {
    ...song,
    song: { ...song.song, parts },
    loop: song.loop && isHeardInLoop ? { ...song.loop, parts: song.loop.parts.map(follow) } : song.loop,
  }
}

/** Parts of the same name whose bars of this track are not all those of this part. */
export function differing(song: Song, index: number, track: string): number[] {
  const part = song.song.parts[index]
  return family(song, index).filter((at) => {
    const other = song.song.parts[at]
    const bars = Math.min(part.bars, other.bars)
    const start = (each: Part) => notesOf(each, track).filter(([tick]) => tick < bars * BAR)
    return at !== index && !same(start(part), start(other))
  })
}

/** Gives a track other notes, here or in all parts of this name, each part its own. */
function replaced(song: Song, index: number, track: string, scope: Scope, notes: (part: Part, at: number, isLoop: boolean) => readonly Note[]): Song {
  const chosen = scope === 'every' ? family(song, index) : [index]
  const change = (parts: Parts, isLoop: boolean): Parts => ({
    ...parts,
    parts: parts.parts.map((part, at) => (isLoop || chosen.includes(at) ? withNotes(part, track, notes(part, at, isLoop)) : part)),
  })
  const next: Song = {
    ...song,
    song: change(song.song, false),
    loop: song.loop && chosen.includes(firstHook(song)) ? change(song.loop, true) : song.loop,
  }
  return sameSong(next, song) ? song : next
}

const partOf = (song: Song, at: number, isLoop: boolean) => (isLoop ? song.loop! : song.song).parts[at]

/** A track as it was generated: here, or in all parts of this name. */
export function restored(song: Song, generated: Song, index: number, track: string, scope: Scope): Song {
  return replaced(song, index, track, scope, (_, at, isLoop) => notesOf(partOf(generated, at, isLoop), track))
}

/** Switches a track off, or on again with the notes that it had when the song was opened, or was generated with. */
export function switched(song: Song, opened: Song, generated: Song, index: number, track: string, isOn: boolean, scope: Scope): Song {
  return replaced(song, index, track, scope, (_, at, isLoop) => {
    if (!isOn) return []
    const had = notesOf(partOf(opened, at, isLoop), track)
    return had.length > 0 ? had : notesOf(partOf(generated, at, isLoop), track)
  })
}

/** The sounds between the parts. They are laid over the finished song and have no notes. */
const LEADING = ['riser', 'reverse', 'swell', 'sweep', 'stop']
const LANDING = ['impact', 'boom', 'crash']
const INNER = 'crashes'

/** The ones of a part, as they follow each other. */
export function effectsOf(part: Part): string[] {
  return [
    ...part.start.filter((name) => LANDING.includes(name)),
    ...(part.crashBars.length > 0 ? [INNER] : []),
    ...part.end.filter((name) => LEADING.includes(name)),
  ]
}

/** Switches one of them, where the generated song has it. */
export function withEffect(song: Song, generated: Song, index: number, effect: string, isOn: boolean, scope: Scope): Song {
  const chosen = scope === 'every' ? family(song, index) : [index]
  const parts = song.song.parts.map((part, at) => {
    const source = generated.song.parts[at]
    if (!chosen.includes(at) || !effectsOf(source).includes(effect) || effectsOf(part).includes(effect) === isOn) return part
    const keeps = (name: string) => (name === effect ? isOn : part.start.includes(name) || part.end.includes(name))
    if (effect === INNER) return { ...part, crashBars: isOn ? source.crashBars : [] }
    return { ...part, start: source.start.filter(keeps), end: source.end.filter(keeps) }
  })
  return parts.every((part, at) => part === song.song.parts[at]) ? song : { ...song, song: { ...song.song, parts } }
}

/** Whether two songs from the same recipe are the same. A track without notes is a track that is not there. */
export function sameSong(a: Song, b: Song): boolean {
  const match = (one: Parts | null, other: Parts | null) =>
    one === other ||
    (one !== null &&
      other !== null &&
      one.parts.every((part, index) => {
        const against = other.parts[index]
        const tracks = new Set([...Object.keys(part.tracks), ...Object.keys(against.tracks)])
        return (
          part === against ||
          (effectsOf(part).join() === effectsOf(against).join() &&
            [...tracks].every((track) => same(notesOf(part, track), notesOf(against, track))))
        )
      }))
  return match(a.song, b.song) && match(a.loop, b.loop)
}

export function countNotes(song: Song): number {
  const parts = [...song.song.parts, ...(song.loop?.parts ?? [])]
  return parts.reduce((sum, part) => sum + Object.values(part.tracks).reduce((all, notes) => all + notes.length, 0), 0)
}

/** The first hook decides the loudness, so it cannot be empty. */
export function canPlay(song: Song): boolean {
  const heard = (parts: Parts) => {
    const hook = parts.parts.find(({ name }) => name === 'hook')
    return hook !== undefined && Object.values(hook.tracks).some((notes) => notes.length > 0)
  }
  return heard(song.song) && (song.loop === null || heard(song.loop))
}

/** The song with the levels of its original, so that fewer hats do not get louder. */
export function withGains(song: Song, gains: Gains, loopGains: Gains | null): Song {
  const isSet = (parts: Parts) => Object.keys(parts.gains.main).length + Object.keys(parts.gains.switch).length > 0
  const given = (parts: Parts, own: Gains) => (isSet(parts) ? parts : { ...parts, gains: own })
  return { ...song, song: given(song.song, gains), loop: song.loop && loopGains ? given(song.loop, loopGains) : song.loop }
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

/**
 * Where the groove of the part plays a place of the grid. Every second 16th comes later, and what lies between moves
 * with it, as swung() of arrange.py does it.
 */
export function felt(part: Part, track: string, tick: number): number {
  const at = tick % (2 * STEP)
  const swing = part.swing * STEP
  const moved = at <= STEP ? (at * (STEP + swing)) / STEP : STEP + swing + ((at - STEP) * (STEP - swing)) / STEP
  return Math.min(ticksOf(part) - 1, tick - at + Math.round(moved) + (part.late[track] ?? 0))
}

/** The opposite: the place of the grid that a played tick stands for. */
export function unfelt(part: Part, track: string, tick: number): number {
  const played = Math.max(0, tick - (part.late[track] ?? 0))
  const at = played % (2 * STEP)
  const swing = part.swing * STEP
  const even = at <= STEP + swing ? (at * STEP) / (STEP + swing) : STEP + ((at - STEP - swing) * STEP) / (STEP - swing)
  return played - at + Math.round(even)
}

/** The notes that belong to a cell of the grid. */
export function inCell(part: Part, track: string, notes: readonly Note[], start: number, width: number): Note[] {
  // The generator rounds halves another way, so a hit can be one tick early.
  const from = start === 0 ? 0 : felt(part, track, start) - 1
  const to = start + width >= ticksOf(part) ? Infinity : felt(part, track, start + width) - 1
  return notes.filter(([tick]) => tick >= from && tick < to)
}

/** A new hit, as loud as this lane plays this step in the other bars. */
export function newHit(part: Part, lane: Lane, tick: number): Note {
  const others = laneNotes(part, lane)
  const step = (at: number) => Math.floor((at % BAR) / STEP)
  const here = others.filter((note) => step(note[0]) === step(tick))
  const velocity = median((here.length > 0 ? here : others).map((note) => note[3])) ?? VELOCITY
  return [felt(part, lane.track, tick), HIT, 0, velocity, lane.lane, false, 0]
}

/** A note as loud as the others of its track. On the 808 it ends where the next one starts. */
export function newNote(part: Part, track: string, tick: number, pitch: number, length = BEAT): Note {
  const at = felt(part, track, tick)
  const notes = notesOf(part, track)
  const end = track === BASS ? Math.min(...notes.map((note) => note[0]).filter((start) => start > at), ticksOf(part)) : ticksOf(part)
  return [at, Math.max(1, Math.min(length, end - at)), pitch, median(notes.map((note) => note[3])) ?? VELOCITY, '', false, 0]
}

/** Adds a note. An 808 that sounds there ends, and one that starts there goes. */
export function added(notes: readonly Note[], note: Note): Note[] {
  return [...notes.filter((each) => each[0] !== note[0] || each[4] !== note[4]), note]
}

/** Ties an 808 note to the one before, or takes that back. Null where there is nothing to slide from. */
export function slid(notes: readonly Note[], tick: number): Note[] | null {
  const index = notes.findIndex((note) => note[0] === tick)
  if (index < 1) return null
  const slides = !notes[index][5]
  return notes.map((note, at) => {
    if (at === index) return with_(note, { slides })
    return at === index - 1 && slides ? with_(note, { length: tick - note[0] }) : note
  })
}

export type Roll = readonly (readonly [number, number, number, number])[]
/** Steps that a roll fills. */
export const stepsOf = (roll: Roll) => Math.ceil((roll.at(-1)![0] + 1) / STEP)

/** A roll of closed hats from a step on. What stood there goes. */
export function rolled(part: Part, tick: number, roll: Roll): Note[] {
  const start = Math.floor(tick / STEP) * STEP
  const lane = { lane: 'closed_hat', track: 'hats' }
  const gone = new Set(inCell(part, 'hats', laneNotes(part, lane), start, stepsOf(roll) * STEP))
  const hits = roll
    .filter(([at]) => start + at < ticksOf(part))
    .map(([at, length, velocity, tune]): Note => [felt(part, 'hats', start + at), length, 0, velocity, lane.lane, false, tune])
  return [...notesOf(part, 'hats').filter((note) => !gone.has(note)), ...hits]
}

/** Bar, beat and 16th, all from 1 on. */
export const placeText = (tick: number) =>
  [Math.floor(tick / BAR), Math.floor((tick % BAR) / BEAT), Math.round(((tick % BEAT) / STEP) * 100) / 100]
    .map((number) => number + 1)
    .join(', ')
