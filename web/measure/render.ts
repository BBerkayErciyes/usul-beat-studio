import { Mixer } from '../src/editor/playback/mixer.worklet.js'
import type { Samples, State } from '../src/editor/playback/protocol.ts'

/** What the mixer makes of its present buffers: one round of the part, after it has been running for a while. */
export function rendered(numbers: string, state: State): { premix: Samples; master: Samples; seconds: number } {
  const { frames } = state
  // The limiter and the filters have to know what comes before the first frame, so the end is played first.
  const before = Math.min(frames, 2 * 44100)
  const mixer = () => {
    const made = new Mixer(JSON.parse(numbers))
    made.start({ ...state, at: frames - before })
    made.curves = state.curves
    for (const track of state.tracks) made.set(track)
    made.master.levels = state.levels
    return made
  }
  const premix = new Float32Array(2 * frames)
  const plain = mixer()
  for (let done = -before; done < frames; ) {
    const count = plain.premix(Math.min(128, done < 0 ? -done : frames - done))
    if (done >= 0) premix.set(plain.mix.subarray(0, 2 * count), 2 * done)
    done += count
  }
  const whole = mixer()
  whole.render(new Float32Array(2 * (before + whole.master.latency)), before + whole.master.latency)
  const master = new Float32Array(2 * frames)
  const started = performance.now()
  whole.render(master, frames)
  return { premix, master, seconds: (performance.now() - started) / 1000 }
}
