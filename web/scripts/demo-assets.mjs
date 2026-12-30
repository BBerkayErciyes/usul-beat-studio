// Fills .demo-assets, the public directory of the static demo: the Python generator, Pyodide, the kits, ready
// examples, headers and licenses. Needs uv, because the worker's own code writes its part.
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { notices, pythonAssets, runWorker } from './python-assets.mjs'

const web = resolve(import.meta.dirname, '..')
const target = join(web, '.demo-assets')

rmSync(target, { recursive: true, force: true })
runWorker(target)
const files = await pythonAssets(join(target, 'core.zip'), target)
rmSync(join(target, 'core.zip'))
const page = join(target, 'demo.json')
const { licenses, ...data } = JSON.parse(readFileSync(page, 'utf8'))
writeFileSync(page, JSON.stringify({ ...data, ...files }))

copyFileSync(join(web, 'demo/_headers'), join(target, '_headers'))
writeFileSync(join(target, 'THIRD_PARTY_NOTICES.txt'), notices(licenses))
