/// <reference lib="webworker" />
import type { PyCallable, PyProxy } from 'pyodide/ffi'
import { HOME, loadPython } from '../python/load.ts'
import type { FromWorker, ToWorker } from './protocol.ts'

let make: PyCallable | undefined

const send = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer })

const fail = (error: unknown) => send({ type: 'failed', reason: String(error) })

async function start(files: Extract<ToWorker, { type: 'start' }>) {
  const pyodide = await loadPython(files, (share) => send({ type: 'progress', share }), fail)
  make = pyodide.runPython(`
from pathlib import Path
from usul_worker.browser import Generator
Generator(Path("${HOME}/generator.json").read_text(encoding="utf-8"), "${HOME}/sounds").make
`) as PyCallable
  send({ type: 'ready' })
}

function answer({ id, message }: Extract<ToWorker, { type: 'make' }>) {
  let result: PyProxy | undefined
  try {
    const onLoop = (bytes: PyProxy) => {
      const loop = bytes.toJs() as Uint8Array<ArrayBuffer>
      send({ type: 'loop', id, loop }, [loop.buffer])
    }
    result = make!(message, onLoop) as PyProxy
    const [midi, wav, loop, file, bpm, key] = result.toJs() as [
      Uint8Array<ArrayBuffer>,
      Uint8Array<ArrayBuffer>,
      Uint8Array<ArrayBuffer> | undefined,
      string,
      number,
      string,
    ]
    const song = { midi, wav, loop: loop ?? null, file, bpm, key }
    const buffers = [midi.buffer, wav.buffer, ...(loop ? [loop.buffer] : [])]
    send({ type: 'made', id, song }, buffers)
  } catch (error) {
    send({ type: 'refused', id, reason: String(error) })
  } finally {
    result?.destroy()
  }
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'make') answer(data)
  else start(data).catch(fail)
}
