/* global AudioWorkletProcessor, registerProcessor, currentTime */

const FRAMES = 4096
/** Frames of one call. */
const QUANTUM = 128

/** Sends what the microphone gives, in mono, with the time of the first frame. */
class Tap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(FRAMES)
    this.filled = 0
    this.startedAt = null
    this.active = true
    this.port.onmessage = () => {
      this.active = false
      this.send()
      this.port.postMessage({ startedAt: this.startedAt })
    }
  }

  send() {
    if (this.filled > 0) this.port.postMessage(this.block.slice(0, this.filled))
    this.filled = 0
  }

  process([channels]) {
    if (!this.active) return false
    if (channels.length === 0 && this.startedAt === null) return true
    this.startedAt ??= currentTime
    // A microphone that drops out for a moment has no channels. Without its silence the rest would come too early.
    const frames = channels.length > 0 ? channels[0].length : QUANTUM
    for (let frame = 0; frame < frames; frame++) {
      let sum = 0
      for (const channel of channels) sum += channel[frame]
      this.block[this.filled++] = channels.length > 0 ? sum / channels.length : 0
      if (this.filled === FRAMES) this.send()
    }
    return true
  }
}

registerProcessor('tap', Tap)
