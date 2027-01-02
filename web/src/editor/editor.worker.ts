/// <reference lib="webworker" />
import type { PyCallable, PyProxy } from 'pyodide/ffi'
import { HOME, loadPython, type PythonFiles } from '../python/load.ts'
import type { Ask, FromEditor, ToEditor } from './protocol.ts'

/** usul_worker.editor.Editor */
type Editor = PyProxy & {
  open: () => string
  gains: () => string
  prepare: (song: string, index: number, number: number) => boolean
  part: (song: string, index: number) => PyProxy
  sound: (index: number, track: string, lane: string, pitch: number) => PyProxy
}
let create: PyCallable | undefined
let editor: Editor | undefined

const send = (message: FromEditor, transfer: Transferable[] = []) => self.postMessage(message, { transfer })
const fail = (reason: unknown) => send({ type: 'failed', reason: String(reason) })

async function start(files: PythonFiles) {
  const python = await loadPython(files, (share) => send({ type: 'progress', share }), fail)
  create = python.runPython(`
from pathlib import Path
from usul_worker.browser import Generator
Generator(Path("${HOME}/generator.json").read_text(encoding="utf-8"), "${HOME}/sounds").edit
`) as PyCallable
  send({ type: 'ready' })
}

function samples(proxy: PyProxy): Float32Array<ArrayBuffer> {
  try {
    const bytes = proxy.toJs() as Uint8Array<ArrayBuffer>
    return new Float32Array(bytes.slice().buffer)
  } finally {
    proxy.destroy()
  }
}

function answer(ask: Ask): string | boolean | Float32Array<ArrayBuffer> {
  if (ask.method === 'open') {
    editor?.destroy()
    editor = create!(ask.payload) as Editor
    return editor.open()
  }
  if (ask.method === 'gains') return editor!.gains()
  if (ask.method === 'prepare') return editor!.prepare(ask.song, ask.index, ask.number)
  if (ask.method === 'part') return samples(editor!.part(ask.song, ask.index))
  return samples(editor!.sound(ask.index, ask.track, ask.lane, ask.pitch))
}

self.onmessage = ({ data }: MessageEvent<ToEditor>) => {
  if (data.type === 'start') return void start(data.files).catch(fail)
  try {
    const result = answer(data.ask)
    send({ type: 'answer', id: data.id, answer: result }, typeof result === 'object' ? [result.buffer] : [])
  } catch (error) {
    send({ type: 'refused', id: data.id, reason: String(error) })
  }
}
