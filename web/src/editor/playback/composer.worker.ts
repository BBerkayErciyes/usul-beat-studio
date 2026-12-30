/// <reference lib="webworker" />
import { Composer } from './composer.ts'
import type { Answer, Answered, Ask, Asked, FromComposer, ToComposer, ToMixer } from './protocol.ts'

type Waiting = { ask: Ask; resolve: (answer: Answer) => void; reject: (error: Error) => void }

/** The engine does one thing at a time: what is heard next goes first. */
function client(port: MessagePort) {
  const queue: Waiting[] = []
  let running: Waiting | undefined
  let lastId = 0
  const next = () => {
    if (running || !(running = queue.shift())) return
    port.postMessage({ id: ++lastId, ask: running.ask } satisfies Asked)
  }
  port.onmessage = ({ data }: MessageEvent<Answered>) => {
    const done = running!
    running = undefined
    if ('error' in data) done.reject(new Error(data.error))
    else done.resolve(data.answer)
    // First what the answer leads to: its next question can be an urgent one.
    setTimeout(next)
  }
  let urgent = 0
  return (ask: Ask, isUrgent: boolean) =>
    new Promise<Answer>((resolve, reject) => {
      const waiting = { ask, resolve, reject }
      if (!isUrgent) queue.push(waiting)
      else {
        // Behind the urgent ones that wait already.
        urgent = Math.min(urgent, queue.length)
        queue.splice(urgent, 0, waiting)
        urgent += 1
        const settle = () => (urgent = Math.max(0, urgent - 1))
        waiting.resolve = (answer) => (settle(), resolve(answer))
        waiting.reject = (error) => (settle(), reject(error))
      }
      next()
    })
}

let composer: Composer
const report = (message: FromComposer) => self.postMessage(message)
const failed = (error: unknown) => report({ type: 'failed', reason: String(error) })

function start({ engine, mixer }: Extract<ToComposer, { type: 'start' }>) {
  const mix = (message: ToMixer) => {
    // Whole buffers are given away. A sound is kept here, so the mixer gets a copy.
    const given = message.type === 'set' ? [message.samples.buffer] : message.type === 'curve' ? [message.values.buffer] : []
    mixer.postMessage(message, given)
  }
  composer = new Composer(client(engine), mix, report)
}

self.onmessage = ({ data }: MessageEvent<ToComposer>) => {
  if (data.type === 'start') start(data)
  if (data.type === 'open') composer.open(data.payload).catch(failed)
  if (data.type === 'part') composer.show(data.song, data.index).catch(failed)
  if (data.type === 'edit') composer.edit(data.edit, data.song)
}
