/* global AudioWorkletProcessor, registerProcessor */

// The mixer of the full editor: adds the tracks of a part, moves its filters and does what the master of the engine does
// (worker/src/usul_worker/song_render.py, engine/mix.py, engine/dsp.py). Only additions and multiplications of its own,
// so that every browser gives the same samples. The class runs without a page too, see mixer.test.ts.

const RATE = 44100
const QUANTUM = 128
/** Frames in which a change comes in, so that nothing clicks. */
const FADE = 220
/** What is changed in one call at most, in frames. The audio thread has 2.9 ms for everything. */
const BUDGET = 60_000

// The filter that moves: windows of 46 ms that overlap, as dsp.swept.
const HOP = 512
const WINDOW = 2048
const SIZE = 2 * WINDOW
/** Frames that a filter needs to forget how it started. */
const WARM = 1024

const cosines = Float64Array.from({ length: SIZE / 2 }, (_, k) => Math.cos((2 * Math.PI * k) / SIZE))
const sines = Float64Array.from({ length: SIZE / 2 }, (_, k) => Math.sin((2 * Math.PI * k) / SIZE))
const hann = Float64Array.from({ length: WINDOW }, (_, k) => 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / WINDOW))
const reversed = Uint16Array.from({ length: SIZE }, (_, k) => {
  let result = 0
  for (let bit = 1; bit < SIZE; bit <<= 1) result = (result << 1) | (k & bit ? 1 : 0)
  return result
})

/** In place. Twice gives the signal backwards, times SIZE. */
function transform(re, im) {
  for (let k = 0; k < SIZE; k++) {
    const other = reversed[k]
    if (other > k) {
      const [a, b] = [re[k], im[k]]
      re[k] = re[other]
      im[k] = im[other]
      re[other] = a
      im[other] = b
    }
  }
  for (let half = 1, step = SIZE / 2; half < SIZE; half *= 2, step /= 2) {
    for (let first = 0; first < SIZE; first += 2 * half) {
      for (let k = 0; k < half; k++) {
        const c = cosines[k * step]
        const s = -sines[k * step]
        const low = first + k
        const high = low + half
        const x = re[high] * c - im[high] * s
        const y = re[high] * s + im[high] * c
        re[high] = re[low] - x
        im[high] = im[low] - y
        re[low] += x
        im[low] += y
      }
    }
  }
}

/** Two channels through filters, one after another. [[b0, b1, b2], [a0, a1, a2]] each. */
class Filters {
  constructor(biquads) {
    this.stages = biquads.map(([b, a]) => ({ b: b.map((v) => v / a[0]), a: a.map((v) => v / a[0]), z: new Float64Array(4) }))
  }

  reset() {
    for (const { z } of this.stages) z.fill(0)
  }

  run(samples, count) {
    for (const { b, a, z } of this.stages) {
      const [b0, b1, b2] = b
      const [, a1, a2] = a
      for (let channel = 0; channel < 2; channel++) {
        let z1 = z[2 * channel]
        let z2 = z[2 * channel + 1]
        for (let at = channel; at < 2 * count; at += 2) {
          const x = samples[at]
          const y = b0 * x + z1
          z1 = b1 * x - a1 * y + z2
          z2 = b2 * x - a2 * y
          samples[at] = y
        }
        z[2 * channel] = z1
        z[2 * channel + 1] = z2
      }
    }
  }
}

/** mix.master() for a signal that never ends. */
class Master {
  constructor({ low, side, knee, later, earlier, ceiling, look, release }) {
    this.low = new Filters(low)
    this.side = new Filters(side)
    this.knee = knee
    this.later = later.map((kernel) => Float64Array.from(kernel))
    this.earlier = earlier.map((kernel) => Float64Array.from(kernel))
    this.taps = later[0].length
    this.ceiling = ceiling
    this.look = look
    this.release = release
    this.latency = this.taps - 1 + look - 1
    const history = () => new Float64Array(this.taps - 1 + QUANTUM)
    this.plain = [history(), history()]
    this.bent = [0, 1].map(() => later.map(history))
    this.sides = new Float64Array(2 * QUANTUM)
    this.held = new Float64Array(look)
    this.waiting = new Float64Array(2 * look)
    this.falling = new Float64Array(look)
    this.at = 0
    this.loudAt = -1
    this.reduction = 0
    this.sum = 0
    this.levels = { drive: 1, trim: 1 }
  }

  clip(x) {
    const { knee } = this
    const size = Math.abs(x)
    return size <= knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((size - knee) / (1 - knee)))
  }

  /** `mix` is changed. */
  run(mix, count, out) {
    const { drive, trim } = this.levels
    this.low.run(mix, count)
    const { sides } = this
    for (let frame = 0; frame < count; frame++) {
      sides[2 * frame] = (mix[2 * frame] - mix[2 * frame + 1]) / 2
      sides[2 * frame + 1] = 0
    }
    this.side.run(sides, count)
    for (let frame = 0; frame < count; frame++) {
      const mid = (mix[2 * frame] + mix[2 * frame + 1]) / 2
      mix[2 * frame] = (mid + sides[2 * frame]) * drive
      mix[2 * frame + 1] = (mid - sides[2 * frame]) * drive
    }
    this.saturate(mix, count)
    this.limit(mix, count, out, trim)
  }

  /** The rounding at four times the rate: between the samples too, so that no new tone folds back. */
  saturate(mix, count) {
    const { taps, later, earlier } = this
    const back = taps - 1
    for (let channel = 0; channel < 2; channel++) {
      const plain = this.plain[channel]
      for (let frame = 0; frame < count; frame++) plain[back + frame] = mix[2 * frame + channel]
      // The history is as long as the filter, so its first value belongs to `back` frames ago.
      for (let frame = 0; frame < count; frame++) mix[2 * frame + channel] = this.clip(plain[frame])
      for (let quarter = 0; quarter < later.length; quarter++) {
        const bent = this.bent[channel][quarter]
        const there = later[quarter]
        const home = earlier[quarter]
        for (let frame = 0; frame < count; frame++) {
          let between = 0
          for (let tap = 0; tap < taps; tap++) between += plain[frame + tap] * there[tap]
          bent[back + frame] = this.clip(between)
        }
        for (let frame = 0; frame < count; frame++) {
          let result = 0
          for (let tap = 0; tap < taps; tap++) result += bent[frame + tap] * home[tap]
          mix[2 * frame + channel] += result
        }
        bent.copyWithin(0, count, count + back)
      }
      plain.copyWithin(0, count, count + back)
      for (let frame = 0; frame < count; frame++) mix[2 * frame + channel] /= 4
    }
  }

  limit(mix, count, out, trim) {
    const { look, held, waiting, falling, ceiling, release } = this
    for (let frame = 0; frame < count; frame++) {
      const at = this.at % look
      const loudest = Math.max(Math.abs(mix[2 * frame]), Math.abs(mix[2 * frame + 1]))
      held[at] = loudest > ceiling ? 20 * Math.log10(loudest / ceiling) : 0
      if (held[at] > 0) this.loudAt = this.at
      waiting[2 * at] = mix[2 * frame]
      waiting[2 * at + 1] = mix[2 * frame + 1]
      let needed = 0
      if (this.loudAt >= 0 && this.at - this.loudAt < look) for (let k = 0; k < look; k++) needed = Math.max(needed, held[k])
      this.reduction = Math.max(needed, this.reduction - release, 0)
      this.sum += this.reduction - falling[at]
      falling[at] = this.reduction
      if (this.reduction === 0 && this.sum < 1e-9) this.sum = 0
      const oldest = (at + 1) % look
      const gain = (this.sum > 0 ? 10 ** (-this.sum / look / 20) : 1) * trim
      out[2 * frame] = waiting[2 * oldest] * gain
      out[2 * frame + 1] = waiting[2 * oldest + 1] * gain
      this.at++
    }
  }
}

export class Mixer {
  constructor(numbers) {
    this.master = new Master(numbers)
    this.position = 0
    this.frames = 0
    this.tracks = new Map()
    this.curves = []
    this.queue = []
    this.played = 0
    this.lent = []
    this.mix = new Float64Array(2 * QUANTUM)
    this.part = new Float64Array(2 * QUANTUM)
    this.moving = new Float64Array(2 * HOP)
    this.re = new Float64Array(SIZE)
    this.im = new Float64Array(SIZE)
    this.gains = new Float64Array(SIZE / 2 + 1)
    this.input = new Float64Array(2 * (WARM + WINDOW))
  }

  // Changes. `start` replaces everything, the others are small enough to be done between two blocks.

  /** An empty part. `frames` is the loop, `long` has its tail too. */
  start({ frames, long, sweep, at = 0 }) {
    Object.assign(this, { frames, long, sweep, position: at })
    this.tracks = new Map()
    this.curves = []
    this.lent = []
    this.forgetWindows()
  }

  forgetWindows() {
    this.windows = new Map()
    this.movingBlock = -1
    this.edges = undefined
  }

  /** A track as a whole. `curves` are the numbers of its duckings, `filters` stand still, `swept` go through the moving one. */
  set({ track, samples, gain, filters, swept, curves }) {
    const old = this.tracks.get(track)
    if (old && !swept) {
      this.fade((at, share) => {
        for (const side of [2 * at, 2 * at + 1]) this.lend(samples, side, (old.samples[side] - samples[side]) * (1 - share))
      })
    }
    this.tracks.set(track, { samples, gain, filters, swept, curves, kind: JSON.stringify(filters) })
    this.arrange()
  }

  /** Tracks with the same filters share them. */
  arrange() {
    const groups = new Map()
    for (const track of this.tracks.values()) {
      const name = `${track.swept} ${track.kind}`
      const known = this.groups?.get(name)?.filters ?? new Filters(track.filters)
      if (!groups.has(name)) groups.set(name, { swept: track.swept, filters: known, tracks: [] })
      groups.get(name).tracks.push(track)
    }
    this.groups = groups
  }

  /** Adds a sound to a track, which goes on at the start when it reaches the end. A negative factor takes it out. */
  add({ track, at, samples, factor }) {
    const { samples: into, swept } = this.tracks.get(track)
    const { long } = this
    const count = samples.length / 2
    for (let done = 0; done < count; ) {
      const place = (at + done) % long
      const length = Math.min(count - done, long - place)
      for (let k = 0; k < 2 * length; k++) into[2 * place + k] += samples[2 * done + k] * factor
      done += length
    }
    if (swept) return
    this.fade((place, share) => {
      const from = (((place - at) % long) + long) % long
      for (let frame = from; frame < count; frame += long)
        for (const side of [0, 1]) this.lend(into, 2 * place + side, -samples[2 * frame + side] * factor * (1 - share))
    })
  }

  /** A piece of a ducking, or all of it. */
  curve({ number, at, values }) {
    const whole = values.length === this.long
    const old = this.curves[number]
    if (whole && !old) return void (this.curves[number] = values)
    const before = []
    this.fade((place, share) => before.push([place, share, old[place]]))
    this.takeBack(old)
    for (let k = 0; k < values.length; k++) old[(at + k) % this.long] = values[k]
    for (const [place, share, value] of before) if (old[place] !== value) this.lend(old, place, (value - old[place]) * (1 - share))
  }

  /** The frames that are played next, in the loop and in the tail, and how far the change has come in there. */
  fade(change) {
    for (let k = 0; k < FADE; k++) {
      const place = (this.position + k) % this.frames
      change(place, k / FADE)
      if (place + this.frames < this.long) change(place + this.frames, k / FADE)
    }
  }

  /** A difference that is taken back when it has been played: in the next round the change is there from the start. */
  lend(buffer, place, value) {
    if (this.lent.at(-1)?.until !== this.played + FADE) this.lent.push({ until: this.played + FADE, values: [] })
    buffer[place] += value
    this.lent.at(-1).values.push([buffer, place, value])
  }

  /** What has been played, or all of a buffer that is about to be written. */
  takeBack(buffer) {
    for (const each of this.lent) {
      if (!buffer && each.until > this.played) continue
      each.values = each.values.filter(([of, place, value]) => {
        if (buffer && of !== buffer) return true
        of[place] -= value
        return false
      })
    }
    this.lent = this.lent.filter(({ values }) => values.length > 0)
  }

  /** Does as much of the waiting changes as fits. Returns the edits that can be heard now, with the frames until then. */
  apply(budget = BUDGET) {
    const heard = []
    while (this.queue.length > 0 && budget > 0) {
      const change = this.queue.shift()
      if (change.type === 'start') this.start(change)
      if (change.type === 'set') this.set(change)
      if (change.type === 'add') this.add(change)
      if (change.type === 'curve') this.curve(change)
      if (change.type === 'levels') this.master.levels = change.levels
      if (change.type === 'done') {
        const isSwept = this.tracks.get(change.track)?.swept
        heard.push({ ...change, lead: this.master.latency + (isSwept ? WINDOW + SIZE / 4 + HOP : 0) })
      }
      budget -= change.type === 'add' ? change.samples.length / 2 : change.type === 'curve' ? change.values.length : 1000
    }
    return heard
  }

  // Sound

  /** Adds some frames of a track, at a place in the long buffer, with its ducking. */
  read({ samples, gain, curves }, from, count, out, at) {
    const [first, second] = [this.curves[curves[0]], this.curves[curves[1]]]
    for (let k = 0; k < count; k++) {
      let level = gain
      if (first) level *= first[from + k]
      if (second) level *= second[from + k]
      out[2 * (at + k)] += samples[2 * (from + k)] * level
      out[2 * (at + k) + 1] += samples[2 * (from + k) + 1] * level
    }
  }

  /** The sum before the master, up to QUANTUM frames that lie in one piece. Returns how many there are. */
  premix(wanted) {
    const { position, frames, long, mix, part } = this
    const swept = this.sweep && [...this.groups.values()].some((group) => group.swept)
    const count = Math.min(wanted, QUANTUM, frames - position, swept ? HOP - (position % HOP) : QUANTUM)
    const tail = Math.min(count, long - frames - position)
    mix.fill(0)
    for (const { swept: isSwept, filters, tracks } of this.groups?.values() ?? []) {
      if (isSwept && this.sweep) continue
      const into = filters.stages.length > 0 ? part : mix
      if (into === part) part.fill(0)
      for (const track of tracks) {
        this.read(track, position, count, into, 0)
        if (tail > 0) this.read(track, position + frames, tail, into, 0)
      }
      if (into !== part) continue
      filters.run(part, count)
      for (let k = 0; k < 2 * count; k++) mix[k] += part[k]
    }
    if (swept) {
      this.move(Math.floor(position / HOP))
      const from = 2 * (position % HOP)
      for (let k = 0; k < 2 * count; k++) mix[k] += this.moving[from + k]
    }
    this.position = (position + count) % frames
    this.played += count
    if (this.lent.length > 0) this.takeBack()
    return count
  }

  render(out, count) {
    const block = new Float64Array(2 * QUANTUM)
    for (let done = 0; done < count; ) {
      const length = this.premix(count - done)
      this.master.run(this.mix, length, block)
      for (let k = 0; k < 2 * length; k++) out[2 * done + k] = block[k]
      done += length
    }
  }

  // The moving filter. A window belongs to a place in the long buffer, and that decides its frequency.

  move(block) {
    if (block === this.movingBlock) return
    this.movingBlock = block
    this.moving.fill(0)
    const from = block * HOP
    const count = Math.min(HOP, this.frames - from)
    this.collect(from, count)
    const tail = Math.min(count, this.long - this.frames - from)
    if (tail > 0) this.collect(from + this.frames, tail)
  }

  collect(from, count) {
    const { long, moving } = this
    const reach = SIZE - WINDOW / 2
    for (const turn of [-long, 0, long]) {
      const first = Math.max(0, Math.ceil((from - reach + 1 - turn) / HOP))
      const last = Math.min(Math.ceil(long / HOP) - 1, Math.floor((from + count - 1 + WINDOW / 2 - turn) / HOP))
      for (let number = first; number <= last; number++) {
        const sound = this.windowed(number)
        const start = number * HOP + turn - WINDOW / 2
        for (let k = Math.max(0, start - from); k < Math.min(count, start + SIZE - from); k++) {
          const weight = this.weight(from + k)
          moving[2 * k] += sound[2 * (from + k - start)] / weight
          moving[2 * k + 1] += sound[2 * (from + k - start) + 1] / weight
        }
      }
    }
  }

  /** How often the windows cover a frame: twice, but not where the last one meets the first. */
  weight(place) {
    if (place >= WINDOW) return 2
    if (!this.edges) {
      this.edges = new Float64Array(WINDOW)
      const { long, edges } = this
      const count = Math.ceil(long / HOP)
      for (let number = 0; number < count; number++) {
        const start = number * HOP
        if (start >= WINDOW && start + WINDOW <= long) continue
        for (let k = 0; k < WINDOW; k++) if ((start + k) % long < WINDOW) edges[(start + k) % long] += hann[k]
      }
    }
    return this.edges[place]
  }

  windowed(number) {
    const known = this.windows.get(number)
    if (known) return known
    const { re, im, gains, input, long } = this
    re.fill(0)
    im.fill(0)
    const start = number * HOP
    for (const { swept, filters, tracks } of this.groups.values()) {
      if (!swept) continue
      const before = filters.stages.length > 0 ? WARM : 0
      input.fill(0)
      for (const track of tracks) {
        for (let done = 0; done < before + WINDOW; ) {
          const place = (start - before + done + long) % long
          const length = Math.min(before + WINDOW - done, long - place)
          this.read(track, place, length, input, done)
          done += length
        }
      }
      filters.reset()
      filters.run(input, before + WINDOW)
      for (let k = 0; k < WINDOW; k++) {
        re[WINDOW / 2 + k] += input[2 * (before + k)] * hann[k]
        im[WINDOW / 2 + k] += input[2 * (before + k) + 1] * hann[k]
      }
    }
    this.strengths((start + WINDOW / 2) % long)
    // Left and right are the two parts of one complex signal. The gains have no phase, so they stay apart.
    transform(re, im)
    for (let k = 0; k < SIZE; k++) {
      const gain = gains[k <= SIZE / 2 ? k : SIZE - k] / SIZE
      re[k] *= gain
      im[k] *= gain
    }
    transform(re, im)
    const result = new Float32Array(2 * SIZE)
    for (let k = 0; k < SIZE; k++) {
      const place = (SIZE - k) % SIZE
      result[2 * k] = re[place]
      result[2 * k + 1] = im[place]
    }
    this.windows.set(number, result)
    if (this.windows.size > 24) this.windows.delete(this.windows.keys().next().value)
    return result
  }

  /** What dsp.low_pass(hz, 0.9) lets through, without its phase. */
  strengths(place) {
    const { low, high, turns } = this.sweep
    const part = turns > 0 ? (1 - Math.cos((2 * Math.PI * turns * place) / this.frames)) / 2 : Math.min(place / this.frames, 1)
    const omega = (2 * Math.PI * Math.min(low * (high / low) ** part, 0.49 * RATE)) / RATE
    const c = Math.cos(omega)
    const alpha = Math.sin(omega) / 1.8
    for (let k = 0; k <= SIZE / 2; k++) {
      const x = k === SIZE / 2 ? -1 : cosines[k]
      const y = k === SIZE / 2 ? 0 : sines[k]
      // |1 + z|^2 = 2 + 2x, squared for the double zero.
      const above = ((1 - c) / 2) * (2 + 2 * x)
      const re = 1 + alpha - 2 * c * x + (1 - alpha) * (2 * x * x - 1)
      const im = 2 * c * y - (1 - alpha) * 2 * x * y
      this.gains[k] = above / Math.hypot(re, im)
    }
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor(
    'mixer',
    class extends AudioWorkletProcessor {
      constructor() {
        super()
        this.block = new Float32Array(2 * QUANTUM)
        this.port.onmessage = ({ data }) => {
          if (data.type === 'open') {
            this.mixer = new Mixer(data.numbers)
            data.composer.onmessage = (event) => this.mixer.queue.push(event.data)
          }
          if (data.type === 'play') this.playing = data.playing
          if (data.type === 'record') this.record = { samples: new Float32Array(2 * data.frames), filled: 0, at: this.mixer.position }
          if (data.type === 'state') this.report('state', this.state())
        }
      }

      report(type, more) {
        this.port.postMessage({ type, ...more })
      }

      state() {
        const { frames, long, sweep, tracks, curves, master } = this.mixer
        return { frames, long, sweep, curves, levels: master.levels, tracks: [...tracks].map(([track, of]) => ({ track, ...of })) }
      }

      process(_, [channels]) {
        const { mixer, block } = this
        if (!mixer) return true
        for (const { type: _type, ...heard } of mixer.apply()) this.report('heard', { ...heard, at: Date.now() + (heard.lead / RATE) * 1000 })
        const count = channels[0].length
        if (!this.playing || mixer.tracks.size === 0) return true
        mixer.render(block, count)
        for (let frame = 0; frame < count; frame++) {
          channels[0][frame] = block[2 * frame]
          if (channels[1]) channels[1][frame] = block[2 * frame + 1]
        }
        if (this.record) this.keep(count)
        return true
      }

      keep(count) {
        const { samples, filled } = this.record
        const length = Math.min(2 * count, samples.length - filled)
        samples.set(this.block.subarray(0, length), filled)
        this.record.filled += length
        if (this.record.filled < samples.length) return
        this.report('recorded', { samples, at: this.record.at })
        this.record = undefined
      }
    },
  )
}
