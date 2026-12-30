// The Python engine for the browser: the code and sounds of the worker, and Pyodide. Used by the static demo and by the
// editor of the studio.
//   node scripts/python-assets.mjs [--core DIRECTORY]
// fills .engine-assets/engine for the studio. DIRECTORY has the output of worker/tools/build_demo_assets.py. Without
// it uv makes it.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const web = resolve(import.meta.dirname, '..')
const packages = join(web, 'node_modules')
const PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']

/** Writes core.zip and demo.json. */
export function runWorker(target) {
  execFileSync(process.env.UV ?? 'uv', ['run', '--locked', 'python', 'tools/build_demo_assets.py', target], {
    cwd: resolve(web, '../worker'),
    stdio: 'inherit',
  })
}

/** Puts everything under names that change with the content. Returns the addresses, relative to `target`. */
export async function pythonAssets(coreZip, target) {
  const { version } = JSON.parse(readFileSync(join(packages, 'pyodide/package.json'), 'utf8'))
  const python = `pyodide/${version}/`
  mkdirSync(join(target, python), { recursive: true })
  for (const file of PYODIDE_FILES) copyFileSync(join(packages, 'pyodide', file), join(target, python, file))
  const numpy = await numpyWheel(version)
  copyFileSync(numpy.path, join(target, python, numpy.name))

  const hash = createHash('sha256').update(readFileSync(coreZip)).digest('hex')
  const core = `core/${hash.slice(0, 16)}.zip`
  mkdirSync(join(target, 'core'), { recursive: true })
  copyFileSync(coreZip, join(target, core))

  // What is loaded with fetch, for the progress bar. The two scripts are imported.
  const fetched = [
    core,
    python + numpy.name,
    ...PYODIDE_FILES.filter((file) => !file.endsWith('.mjs')).map((file) => python + file),
  ]
  const bytes = fetched.reduce((sum, file) => sum + statSync(join(target, file)).size, 0)
  return { python: { path: python, bytes }, core }
}

/**
 * The npm package of Pyodide has no packages. The wheel is downloaded once, from the release that is pinned in
 * package.json, and checked against the checksum in that package.
 */
async function numpyWheel(version) {
  const lock = JSON.parse(readFileSync(join(packages, 'pyodide/pyodide-lock.json'), 'utf8'))
  const { file_name: name, sha256 } = lock.packages.numpy
  const cache = join(packages, '.cache/pyodide-wheels')
  const path = join(cache, name)
  const checked = (content) => createHash('sha256').update(content).digest('hex') === sha256
  if (!existsSync(path) || !checked(readFileSync(path))) {
    const response = await fetch(`https://cdn.jsdelivr.net/pyodide/v${version}/full/${name}`)
    if (!response.ok) throw new Error(`${name} cannot be downloaded: HTTP ${response.status}`)
    const content = Buffer.from(await response.arrayBuffer())
    if (!checked(content)) throw new Error(`${name} does not have the expected checksum`)
    mkdirSync(cache, { recursive: true })
    writeFileSync(path, content)
  }
  return { name, path }
}

/** The overview and every license text in one file. `licenses` are those from demo.json. */
export function notices(licenses) {
  const directory = join(web, 'demo/licenses')
  const texts = readdirSync(directory).map((file) => [file.replace('.txt', ''), join(directory, file)])
  for (const name of ['react', 'react-dom', 'scheduler', '@tanstack/react-query', '@tanstack/query-core']) {
    texts.push([name, join(packages, name, 'LICENSE')])
  }
  texts.push(['@fontsource-variable/archivo', join(packages, '@fontsource-variable/archivo/LICENSE')])
  const all = [...texts.map(([name, path]) => [name, readFileSync(path, 'utf8')]), ...Object.entries(licenses)]
  const line = '='.repeat(80)
  return [
    readFileSync(join(web, '../THIRD_PARTY_NOTICES.md'), 'utf8'),
    ...all.map(([name, text]) => `${line}\n${name}\n${line}\n\n${text.replaceAll('\r\n', '\n').trim()}\n`),
  ].join('\n')
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { core: { type: 'string' } } })
  const assets = join(web, '.engine-assets')
  const made = values.core ?? join(assets, 'made')
  const target = join(assets, 'public/engine')
  rmSync(assets, { recursive: true, force: true })
  if (!values.core) runWorker(made)
  const files = await pythonAssets(join(made, 'core.zip'), target)
  const { modelVersion, licenses } = JSON.parse(readFileSync(join(made, 'demo.json'), 'utf8'))
  writeFileSync(join(target, 'engine.json'), JSON.stringify({ modelVersion, ...files }))
  writeFileSync(join(target, 'THIRD_PARTY_NOTICES.txt'), notices(licenses))
}
