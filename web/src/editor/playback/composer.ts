import type { Note, Song } from '../song.ts'
import { difference, ducked, duckedSpan, frameOf, soundsOf, type Ducking, type Sound } from './notes.ts'
import type { Answer, Ask, Description, FromComposer, Kept, Levels, Samples, ToMixer, Way, Whole } from './protocol.ts'

/** Bytes of sounds and buffers together. */
const KEPT = 200_000_000

type Engine = (ask: Ask, isUrgent: boolean) => Promise<Answer>
type Track = {
  isLoaded: boolean
  /** What the buffer in the mixer has, and what it should have. */
  has: readonly Note[]
  near: readonly Note[]
  wants: readonly Note[]
  edits: number[]
  isBusy: boolean
}

/**
 * Knows the sounds of one part and tells the mixer what to add and to take out. The buffers live in the mixer only.
 * Runs in a worker of its own, so that a slow engine never holds up a change whose sounds are there.
 */
export class Composer {
  readonly #engine: Engine
  readonly #mix: (message: ToMixer) => void
  readonly #report: (message: FromComposer) => void
  /** Oldest first. */
  readonly #voices = new Map<string, Samples>()
  readonly #tracks = new Map<string, Track>()
  #shapes: Ducking[] = []
  #part!: { index: number; song: Song; of: Description; name: string }
  #buffers = 0
  #round = 0
  #levels: Levels | undefined

  constructor(engine: Engine, mix: (message: ToMixer) => void, report: (message: FromComposer) => void) {
    this.#engine = engine
    this.#mix = mix
    this.#report = report
  }

  async open(payload: string) {
    this.#report({ type: 'opened', answer: (await this.#engine({ method: 'open', payload }, true)) as string })
  }

  /** Starts a part as the engine renders it. Its single sounds come later, while it plays. */
  async show(song: Song, index: number) {
    const started = performance.now()
    const round = ++this.#round
    const data = JSON.stringify(song)
    const { sounds, colour, switched, tracks } = song.song.parts[index]
    const of = JSON.parse((await this.#engine({ method: 'describe', song: data, index }, true)) as string) as Description
    if (round !== this.#round) return
    this.#part = { index, song, of, name: JSON.stringify([sounds, colour, switched]) }
    this.#tracks.clear()
    this.#shapes = []
    this.#buffers = 0
    const wholes: [string, Whole][] = []
    for (const track of Object.keys(of.tracks)) {
      wholes.push([track, (await this.#engine({ method: 'whole', song: data, index, track }, true)) as Whole])
      if (round !== this.#round) return
    }
    const levels = this.#levels ?? (JSON.parse((await this.#engine({ method: 'level', exact: false }, true)) as string) as Levels)
    if (round !== this.#round) return
    this.#mix({ type: 'start', frames: of.frames, long: of.long, sweep: of.sweep })
    this.#mix({ type: 'levels', levels })
    for (const [track, whole] of wholes) {
      const notes = tracks[track] ?? []
      this.#tracks.set(track, { isLoaded: false, has: notes, near: this.#snares(track, song), wants: notes, edits: [], isBusy: false })
      this.#set(track, whole)
    }
    this.#report({ type: 'playable', index, ms: performance.now() - started })
    await this.#complete(round)
  }

  /** The rest, when nothing else waits: the sound of every note, and the level that the file will have. */
  async #complete(round: number) {
    for (const [name, track] of this.#tracks) {
      if (!this.#part.of.tracks[name].sums) continue
      for (const sound of this.#soundsOf(name, track.has, track.near)) {
        await this.#voice(name, sound, false)
        if (round !== this.#round) return
      }
    }
    if (!this.#levels) {
      this.#levels = JSON.parse((await this.#engine({ method: 'level', exact: true }, false)) as string) as Levels
      if (round !== this.#round) return
      this.#mix({ type: 'levels', levels: this.#levels })
    }
    await this.#engine({ method: 'forget' }, false)
    if (round === this.#round) this.#report({ type: 'complete', index: this.#part.index, kept: this.kept() })
  }

  kept(): Kept {
    return { voices: this.#voiceBytes(), buffers: this.#buffers, sounds: this.#voices.size }
  }

  /** The part has other notes now. */
  edit(edit: number, song: Song) {
    const { of, index, song: before } = this.#part
    this.#part.song = song
    const { tracks } = song.song.parts[index]
    const ways: Record<string, Way> = {}
    const changed = new Set<string>()
    for (const name of new Set([...Object.keys(tracks), ...this.#tracks.keys()])) {
      const notes = tracks[name] ?? []
      if ((before.song.parts[index].tracks[name] ?? []) !== notes) changed.add(name)
    }
    if (changed.has('snare') && this.#tracks.has('hats')) changed.add('hats')
    for (const name of changed) {
      const track = this.#tracks.get(name) ?? { isLoaded: false, has: [], near: [], wants: [], edits: [], isBusy: false }
      this.#tracks.set(name, track)
      track.wants = tracks[name] ?? []
      track.edits.push(edit)
      if (!of.tracks[name]?.sums) ways[name] = 'whole'
      else ways[name] = this.#changes(name, track).every(({ sound }) => this.#voices.has(this.#name(sound))) ? 'known' : 'new'
    }
    this.#report({ type: 'planned', edit, ways })
    if (changed.has('kick')) this.#duck(before.song.parts[index].tracks.kick ?? [], tracks.kick ?? [])
    for (const name of changed) void this.#follow(name).catch((error: unknown) => this.#report({ type: 'failed', reason: String(error) }))
  }

  /** Brings a track to the notes that it should have. The old sound stays until all of the new one is there. */
  async #follow(name: string) {
    const track = this.#tracks.get(name)!
    if (track.isBusy) return
    track.isBusy = true
    const round = this.#round
    while (track.edits.length > 0) {
      const [wants, edits] = [track.wants, track.edits]
      const song = this.#part.song
      const near = this.#snares(name, song)
      if (this.#part.of.tracks[name]?.sums) {
        const changes = this.#changes(name, track)
        const missing = changes.filter(({ sound }) => !this.#voices.has(this.#name(sound)))
        // A copy: an old sound can be thrown away while a new one is made.
        const found = new Map(changes.map(({ sound }) => [sound, this.#voices.get(this.#name(sound))]))
        for (const { sound } of missing) found.set(sound, await this.#voice(name, sound, true))
        if (round !== this.#round) return
        if (track.wants !== wants || this.#snares(name, this.#part.song) !== near) continue
        for (const { sound, factor } of changes) this.#mix({ type: 'add', track: name, at: sound.start, samples: found.get(sound)!, factor })
      } else {
        if (!this.#part.of.tracks[name] && wants.length > 0) {
          const answer = await this.#engine({ method: 'describe', song: JSON.stringify(song), index: this.#part.index }, true)
          if (round !== this.#round) return
          this.#part.of = JSON.parse(answer as string) as Description
        }
        const ask: Ask = { method: 'whole', song: JSON.stringify(song), index: this.#part.index, track: name }
        const whole = wants.length > 0 ? ((await this.#engine(ask, true)) as Whole) : null
        if (round !== this.#round) return
        if (track.wants !== wants) continue
        this.#set(name, whole ?? { samples: new Float32Array(2 * this.#part.of.long), ducking: [], gain: 1 })
      }
      Object.assign(track, { has: wants, near })
      for (const edit of edits) this.#mix({ type: 'done', edit, track: name })
      track.edits = track.edits.filter((edit) => !edits.includes(edit))
    }
    track.isBusy = false
  }

  #snares = (track: string, song: Song): readonly Note[] => (track === 'hats' ? song.song.parts[this.#part.index].tracks.snare : undefined) ?? NONE
  #soundsOf = (track: string, notes: readonly Note[], near: readonly Note[]) => soundsOf(track, notes, near, this.#part.of)
  #changes = (name: string, { has, near, wants }: Track) =>
    difference(this.#soundsOf(name, has, near), this.#soundsOf(name, wants, this.#snares(name, this.#part.song)))

  #set(track: string, { samples, ducking, gain }: Whole) {
    const { gain: room, filters, swept } = this.#part.of.tracks[track] ?? { gain: 1, filters: [], swept: false }
    const kicks = this.#part.song.song.parts[this.#part.index].tracks.kick ?? []
    const curves = ducking.map((shape) => {
      const known = this.#shapes.findIndex((each) => JSON.stringify(each) === JSON.stringify(shape))
      if (known >= 0) return known
      this.#shapes.push(shape)
      this.#curve(this.#shapes.length - 1, kicks, 0, this.#part.of.long)
      this.#buffers += 4 * this.#part.of.long
      return this.#shapes.length - 1
    })
    if (!this.#tracks.get(track)!.isLoaded) this.#buffers += samples.byteLength
    this.#tracks.get(track)!.isLoaded = true
    this.#mix({ type: 'set', track, samples, gain: gain * room, filters, swept, curves })
  }

  /** The kicks have moved: only the frames around them change. */
  #duck(before: readonly Note[], after: readonly Note[]) {
    const [old, now] = [before, after].map((notes) => new Set(notes.map(([tick]) => tick)))
    const moved = [...old].filter((tick) => !now.has(tick)).concat([...now].filter((tick) => !old.has(tick)))
    const { perTick } = this.#part.of
    this.#shapes.forEach((shape, number) => {
      for (const tick of moved) {
        const { from, count } = duckedSpan(frameOf(tick, perTick), shape)
        this.#curve(number, after, from, count)
      }
    })
  }

  #curve(number: number, kicks: readonly Note[], from: number, count: number) {
    const { perTick, long } = this.#part.of
    const hits = kicks.map(([tick]) => frameOf(tick, perTick))
    this.#mix({ type: 'curve', number, at: ((from % long) + long) % long, values: ducked(hits, this.#shapes[number], from, count, long) })
  }

  #name = (sound: Sound) => `${this.#part.name} ${sound.key}`

  async #voice(track: string, sound: Sound, isUrgent: boolean): Promise<Samples> {
    const name = this.#name(sound)
    let samples = this.#voices.get(name)
    if (!samples) {
      const { index } = this.#part
      const ask: Ask = { method: 'voice', index, track, notes: JSON.stringify(sound.notes), near: JSON.stringify(sound.near) }
      samples = (await this.#engine(ask, isUrgent)) as Samples
    }
    this.#voices.delete(name)
    this.#voices.set(name, samples)
    for (const old of this.#voices.keys()) {
      if (this.#voiceBytes() + this.#buffers <= KEPT || old === name) break
      this.#voices.delete(old)
    }
    return samples
  }

  #voiceBytes = () => [...this.#voices.values()].reduce((sum, { byteLength }) => sum + byteLength, 0)
}
const NONE: readonly Note[] = []
