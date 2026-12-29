// Fills .demo-assets, the public directory of the static demo: the Python generator, Pyodide, the kits, ready
// examples, headers and licenses. Needs uv, because the worker's own code writes its part.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const web = resolve(import.meta.dirname, '..')
const worker = resolve(web, '../worker')
const target = join(web, '.demo-assets')
const packages = join(web, 'node_modules')
const PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']

rmSync(target, { recursive: true, force: true })
execFileSync(
  process.env.UV ?? 'uv',
  ['run', '--locked', 'python', 'tools/build_demo_assets.py', target],
  { cwd: worker, stdio: 'inherit' },
)

const { version } = JSON.parse(readFileSync(join(packages, 'pyodide/package.json'), 'utf8'))
const python = `pyodide/${version}/`
mkdirSync(join(target, python), { recursive: true })
for (const file of PYODIDE_FILES) copyFileSync(join(packages, 'pyodide', file), join(target, python, file))
const numpy = await numpyWheel()
copyFileSync(numpy.path, join(target, python, numpy.name))

const hash = createHash('sha256').update(readFileSync(join(target, 'core.zip'))).digest('hex')
const core = `core/${hash.slice(0, 16)}.zip`
mkdirSync(join(target, 'core'))
renameSync(join(target, 'core.zip'), join(target, core))

// What is loaded with fetch, for the progress bar. The two scripts are imported.
const fetched = [
  core,
  python + numpy.name,
  ...PYODIDE_FILES.filter((file) => !file.endsWith('.mjs')).map((file) => python + file),
]
const bytes = fetched.reduce((sum, file) => sum + statSync(join(target, file)).size, 0)
const page = join(target, 'demo.json')
const { licenses, ...data } = JSON.parse(readFileSync(page, 'utf8'))
writeFileSync(page, JSON.stringify({ ...data, python: { path: python, bytes }, core }))

copyFileSync(join(web, 'demo/_headers'), join(target, '_headers'))
writeFileSync(join(target, 'THIRD_PARTY_NOTICES.txt'), notices())

/**
 * The npm package of Pyodide has no packages. The wheel is downloaded once, from the release that is pinned in
 * package.json, and checked against the checksum in that package.
 */
async function numpyWheel() {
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

/** The overview and every license text in one file. */
function notices() {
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
