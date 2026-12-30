import tapUrl from './tap.worklet.js?url&no-inline'

export type RecordProblem = 'denied' | 'missing' | 'unsupported' | 'silent'

export class RecordError extends Error {
  override name = 'RecordError'
  readonly problem: RecordProblem

  constructor(problem: RecordProblem, cause?: unknown) {
    super(problem, { cause })
    this.problem = problem
  }
}

/** Made for calls, and harmful to singing. */
const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }

export type Take = {
  samples: Float32Array<ArrayBuffer>
  /** The clock of the context when the first frame came in. */
  startedAt: number
  /** Seconds between the air and that clock, as far as the browser knows. */
  delay: number
}

/** Asks for the microphone and records from now on, without compression, on the clock of the context. */
export async function record(context: AudioContext): Promise<{ stop: () => Promise<Take>; cancel: () => void }> {
  if (!navigator.mediaDevices || !context.audioWorklet) throw new RecordError('unsupported')
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: RAW })
  } catch (error) {
    const name = error instanceof Error ? error.name : ''
    throw new RecordError(name === 'NotAllowedError' ? 'denied' : 'missing', error)
  }
  try {
    await context.audioWorklet.addModule(tapUrl)
    // Some browsers refuse a microphone whose rate is not that of the context.
    const source = context.createMediaStreamSource(stream)
    const tap = new AudioWorkletNode(context, 'tap', { numberOfOutputs: 1 })
    const blocks: Float32Array[] = []
    const ended = new Promise<number | null>((resolve) => {
      tap.port.onmessage = ({ data }: MessageEvent<Float32Array | { startedAt: number | null }>) => {
        if (data instanceof Float32Array) blocks.push(data)
        else resolve(data.startedAt)
      }
    })
    // A node that leads nowhere may not be run. Its output is silence.
    source.connect(tap).connect(context.destination)
    const end = () => {
      tap.port.postMessage('stop')
      stream.getTracks().forEach((track) => track.stop())
    }
    const disconnect = () => {
      source.disconnect()
      tap.disconnect()
    }
    const { latency } = stream.getAudioTracks()[0].getSettings() as { latency?: number }
    return {
      cancel: () => {
        end()
        disconnect()
      },
      stop: async () => {
        end()
        const startedAt = await ended
        disconnect()
        if (startedAt === null) throw new RecordError('silent')
        const samples = new Float32Array(blocks.reduce((sum, block) => sum + block.length, 0))
        let at = 0
        for (const block of blocks) {
          samples.set(block, at)
          at += block.length
        }
        return { samples, startedAt, delay: latency ?? 0 }
      },
    }
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop())
    throw new RecordError('unsupported', error)
  }
}
