/// <reference lib="webworker" />
import type { PyodideAPI } from 'pyodide'
import type { PyCallable, PyProxy } from 'pyodide/ffi'
import { Helpers } from './helpers.ts'
import type { FromWorker, ToWorker } from './protocol.ts'

const HOME = '/core'
type Bytes = Uint8Array<ArrayBuffer>
/** usul_worker.browser.Making */
type Making = PyProxy & {
  step: (hasHelpers: boolean) => number
  task: (number: number) => PyProxy
  answer: (number: number, result: PyProxy) => void
  do: (number: number) => void
  made: () => PyProxy
}
let pyodide: PyodideAPI
let helpers: Helpers
let begin: PyCallable | undefined
let help: PyCallable | undefined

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

async function start(message: Extract<ToWorker, { type: 'start' }>) {
  const { python, core, bytes, helpers: count, isHelper } = message
  watchFetch(bytes)
  const archive = fetch(core).then((response) => response.arrayBuffer())
  // The files of Pyodide stay as they are, so the bundler must not touch this import.
  const { loadPyodide } = (await import(/* @vite-ignore */ `${python}pyodide.mjs`)) as typeof import('pyodide')
  const [loaded, files]: [PyodideAPI, ArrayBuffer] = await Promise.all([loadPyodide({ indexURL: python }), archive])
  pyodide = loaded
  await pyodide.loadPackage('numpy')
  // Now everything is in the cache of the browser, so nothing is downloaded twice. They start beside the rest of this.
  helpers = new Helpers(count, { ...message, helpers: 0, isHelper: true }, () => new Worker(self.location.href, { type: 'module' }))
  pyodide.unpackArchive(files, 'zip', { extractDir: HOME })
  pyodide.runPython(`import sys; sys.path.insert(0, "${HOME}")`)
  if (isHelper) help = pyodide.runPython(`from usul_worker.browser import helper; helper("${HOME}/sounds")`) as PyCallable
  else {
    begin = pyodide.runPython(`
from pathlib import Path
from usul_worker.browser import Generator
Generator(Path("${HOME}/generator.json").read_text(encoding="utf-8"), "${HOME}/sounds").start
`) as PyCallable
  }
  send({ type: 'ready' })
}

/** Python copies what it gets, so nothing stays behind. */
function given<T>(bytes: Bytes, read: (bytes: PyProxy) => T): T {
  const proxy = pyodide.toPy(bytes) as PyProxy
  try {
    return read(proxy)
  } finally {
    proxy.destroy()
  }
}

function taken(proxy: PyProxy): Bytes {
  try {
    return proxy.toJs() as Bytes
  } finally {
    proxy.destroy()
  }
}

async function answer({ id, message }: Extract<ToWorker, { type: 'make' }>) {
  let making: Making | undefined
  let result: PyProxy | undefined
  try {
    const onLoop = (bytes: PyProxy, bpm: number, key: string) => {
      const loop = bytes.toJs() as Bytes
      send({ type: 'loop', id, loop, bpm, key }, [loop.buffer])
    }
    const song = (making = begin!(message, onLoop) as Making)
    const step = () => song.step(helpers.count > 0)
    for (let count = step(); count > 0; count = step()) {
      await helpers.run({
        count,
        task: (number) => taken(song.task(number)),
        answer: (number, bytes) => given(bytes, (proxy) => song.answer(number, proxy)),
        own: (number) => song.do(number),
      })
    }
    result = making.made()
    const [midi, wav, loop, file, bpm, key] = result.toJs() as [Bytes, Bytes, Bytes | undefined, string, number, string]
    const buffers = [midi.buffer, wav.buffer, ...(loop ? [loop.buffer] : [])]
    send({ type: 'made', id, song: { midi, wav, loop: loop ?? null, file, bpm, key } }, buffers)
  } catch (error) {
    send({ type: 'refused', id, reason: String(error) })
  } finally {
    result?.destroy()
    making?.destroy()
  }
}

/** One song after the other. */
let last: Promise<void> = Promise.resolve()

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'make') last = last.then(() => answer(data))
  else if (data.type === 'start') start(data).catch(fail)
  else {
    try {
      const result = taken(given(data.task, (proxy) => help!(proxy) as PyProxy))
      send({ type: 'helped', id: data.id, result }, [result.buffer])
    } catch (error) {
      fail(error)
    }
  }
}
