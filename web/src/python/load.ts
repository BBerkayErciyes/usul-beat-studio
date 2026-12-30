/// <reference lib="webworker" />
import type { PyodideAPI } from 'pyodide'

/** Absolute addresses, and how much is loaded in all. */
export type PythonFiles = { python: string; core: string; bytes: number }

/** Where the code of the project is, inside Python. */
export const HOME = '/core'

/**
 * Pyodide reports no progress, and it waits forever when one of its files cannot be loaded. So every fetch goes through
 * here: the bytes are counted, and a failure is reported at once.
 */
function watchFetch(total: number, onProgress: (share: number) => void, onFailure: (reason: unknown) => void) {
  const plainFetch = self.fetch
  let loaded = 0
  self.fetch = async (...request) => {
    const response = await plainFetch(...request).catch((error: unknown) => {
      onFailure(error)
      throw error
    })
    if (!response.ok || !response.body) {
      onFailure(`HTTP ${response.status}`)
      return response
    }
    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        loaded += chunk.byteLength
        onProgress(Math.min(1, loaded / total))
        controller.enqueue(chunk)
      },
    })
    response.body.pipeTo(counter.writable).catch(onFailure)
    const { status, statusText, headers } = response
    return new Response(counter.readable, { status, statusText, headers })
  }
}

/** Python with numpy and the code of the project, ready to import usul_worker. */
export async function loadPython(
  { python, core, bytes }: PythonFiles,
  onProgress: (share: number) => void,
  onFailure: (reason: unknown) => void,
): Promise<PyodideAPI> {
  watchFetch(bytes, onProgress, onFailure)
  const archive = fetch(core).then((response) => response.arrayBuffer())
  // The files of Pyodide stay as they are, so the bundler must not touch this import.
  const { loadPyodide } = (await import(/* @vite-ignore */ `${python}pyodide.mjs`)) as typeof import('pyodide')
  const [pyodide, files]: [PyodideAPI, ArrayBuffer] = await Promise.all([loadPyodide({ indexURL: python }), archive])
  await pyodide.loadPackage('numpy')
  pyodide.unpackArchive(files, 'zip', { extractDir: HOME })
  pyodide.runPython(`import sys; sys.path.insert(0, "${HOME}")`)
  return pyodide
}
