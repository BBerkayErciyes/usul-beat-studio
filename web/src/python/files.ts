import type { PythonFiles } from './load.ts'

/** Written by scripts/python-assets.mjs. The addresses are relative to the file that this stands in. */
export type EngineData = { modelVersion: string; python: { path: string; bytes: number }; core: string }

export function engineFiles({ modelVersion, python, core }: EngineData, base: string): PythonFiles & { modelVersion: string } {
  const address = (path: string) => new URL(path, base).href
  return { modelVersion, python: address(python.path), core: address(core), bytes: python.bytes }
}
