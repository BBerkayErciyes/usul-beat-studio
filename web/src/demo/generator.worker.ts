/// <reference lib="webworker" />
import type { PyodideAPI } from 'pyodide'
import type { PyCallable, PyProxy } from 'pyodide/ffi'
import type { FromWorker, ToWorker } from './protocol.ts'

const HOME = '/core'
let make: PyCallable | undefined

const send = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer })

const fail = (error: unknown) => send({ type: 'failed', reason: String(error) })

/**
 * Pyodide reports no progress, and it waits forever when one of its files cannot be loaded. So every fetch goes through
 * here: the bytes are counted, and a failure is reported at once.
 */
function watchFetch(total: number) {
  const plainFetch = self.fetch
  let loaded = 0
  self.fetch = async (...request) => {
    const response = await plainFetch(...request).catch((error: unknown) => {
      fail(error)
      throw error
    })
    if (!response.ok || !response.body) {
      fail(`HTTP ${response.status}`)
      return response
    }
    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        loaded += chunk.byteLength
        send({ type: 'progress', share: Math.min(1, loaded / total) })
        controller.enqueue(chunk)
      },
    })
    response.body.pipeTo(counter.writable).catch(fail)
    const { status, statusText, headers } = response
    return new Response(counter.readable, { status, statusText, headers })
  }
}

async function start({ python, core, bytes }: Extract<ToWorker, { type: 'start' }>) {
  watchFetch(bytes)
  const archive = fetch(core).then((response) => response.arrayBuffer())
  // The files of Pyodide stay as they are, so the bundler must not touch this import.
  const { loadPyodide } = (await import(/* @vite-ignore */ `${python}pyodide.mjs`)) as typeof import('pyodide')
  const [pyodide, files]: [PyodideAPI, ArrayBuffer] = await Promise.all([loadPyodide({ indexURL: python }), archive])
  await pyodide.loadPackage('numpy')
  pyodide.unpackArchive(files, 'zip', { extractDir: HOME })
  make = pyodide.runPython(`
import sys
from pathlib import Path
sys.path.insert(0, "${HOME}")
from usul_worker.browser import Generator
Generator(Path("${HOME}/generator.json").read_text(encoding="utf-8"), "${HOME}/sounds").make
`) as PyCallable
  send({ type: 'ready' })
}

function answer({ id, message }: Extract<ToWorker, { type: 'make' }>) {
  let result: PyProxy | undefined
  try {
    const onLoop = (bytes: PyProxy, bpm: number, key: string) => {
      const loop = bytes.toJs() as Uint8Array<ArrayBuffer>
      send({ type: 'loop', id, loop, bpm, key }, [loop.buffer])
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
