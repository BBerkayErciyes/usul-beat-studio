import { notesOf, type Part, type Song } from './song.ts'

type Channels = Float32Array<ArrayBuffer>[]
/** About fifteen minutes of sound. All parts of a song fit, and some steps back. */
const KEPT = 300_000_000
const sizeOf = (channels: Channels) => channels.reduce((sum, channel) => sum + channel.byteLength, 0)

/** The previews that were made, so that a part that was heard before is there at once. */
export class Loops {
  readonly #made = new Map<Part, Channels>()
  readonly #opened: Song
  readonly #room: number

  constructor(opened: Song, room = KEPT) {
    this.#opened = opened
    this.#room = room
  }

  get(song: Song, index: number): Channels | undefined {
    const part = song.song.parts[index]
    const made = this.#made.get(part)
    if (made) {
      this.#made.delete(part)
      this.#made.set(part, made)
    }
    return made
  }

  set(song: Song, index: number, channels: Channels): void {
    const part = song.song.parts[index]
    if (!this.#dependsOnNothingElse(part)) return
    this.#made.delete(part)
    this.#made.set(part, channels)
    let size = [...this.#made.values()].reduce((sum, each) => sum + sizeOf(each), 0)
    for (const [old, each] of this.#made) {
      if (size <= this.#room || old === part) break
      this.#made.delete(old)
      size -= sizeOf(each)
    }
  }

  /** A part never changes, an edit makes another one. But the level of an added track is taken from the whole song. */
  #dependsOnNothingElse(part: Part): boolean {
    const known = this.#opened.song.parts.filter(({ switched }) => switched === part.switched)
    return Object.keys(part.tracks).every(
      (track) => notesOf(part, track).length === 0 || known.some((each) => notesOf(each, track).length > 0),
    )
  }
}
