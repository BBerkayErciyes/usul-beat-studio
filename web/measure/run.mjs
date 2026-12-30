// Measures one song in one browser, see docs/validation/editor-playback.md. Needs `npm run engine` and `npm run build:measure`.
//   node measure/run.mjs --browser chromium --case CASE.json --out DIRECTORY
// CASE.json is {name, payload, everyPart}. Writes case.json, times.json and the samples for worker/tools/compare_playback.py.
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { parseArgs } from 'node:util'
import * as playwright from '@playwright/test'

const { values } = parseArgs({ options: { browser: { type: 'string' }, case: { type: 'string' }, out: { type: 'string' } } })
const { name, payload, everyPart } = JSON.parse(readFileSync(values.case, 'utf8'))
const root = resolve(import.meta.dirname, '../dist-measure')
const out = resolve(values.out)
mkdirSync(out, { recursive: true })
const MINUTES = 60_000

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm' }
const inside = (directory, path) => {
  const file = resolve(directory, `.${path}`)
  return file.startsWith(directory + sep) ? file : undefined
}
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
  if (request.method === 'PUT' && path.startsWith('/out/')) {
    const file = inside(out, path.slice(4))
    if (!file) return response.writeHead(400).end()
    await pipeline(request, createWriteStream(file))
    return response.writeHead(204).end()
  }
  const file = inside(root, path === '/' ? '/index.html' : path)
  if (!file || !existsSync(file) || !statSync(file).isFile()) return response.writeHead(404).end()
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': statSync(file).size })
  createReadStream(file).pipe(response)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const address = `http://127.0.0.1:${server.address().port}/`

/** Bytes of a process and all that it has started, with shared pages counted once. Linux only. */
function memory(pid) {
  const parents = new Map()
  for (const each of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    // The name of the program stands in brackets and can have spaces.
    const stat = attempt(() => readFileSync(`/proc/${each}/stat`, 'utf8'))
    if (stat) parents.set(Number(each), Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]))
  }
  const isOurs = (each) => each === pid || (parents.has(each) && isOurs(parents.get(each)))
  let sum = 0
  for (const each of [...parents.keys()].filter(isOurs)) {
    const rollup = attempt(() => readFileSync(`/proc/${each}/smaps_rollup`, 'utf8'))
    sum += 1024 * Number(rollup?.match(/^Pss:\s+(\d+)/m)?.[1] ?? 0)
  }
  return sum
}
/** A process can end at any moment. */
function attempt(read) {
  try {
    return read()
  } catch {
    return undefined
  }
}

/** A new browser with the page, and the highest memory that the page added to it. */
async function withPage(use) {
  const options = values.browser === 'firefox' ? { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } : {}
  const started = await playwright[values.browser].launchServer(options)
  const browser = await playwright[values.browser].connect(started.wsEndpoint())
  const page = await browser.newPage()
  page.setDefaultTimeout(20 * MINUTES)
  page.on('console', (message) => message.type() === 'error' && console.error(message.text()))
  await page.goto('about:blank')
  await new Promise((done) => setTimeout(done, 2000))
  const pid = started.process().pid
  const empty = memory(pid)
  let peak = 0
  const timer = setInterval(() => (peak = Math.max(peak, memory(pid) - empty)), 250)
  try {
    await page.goto(address)
    await page.click('button')
    const result = await use(page)
    return { ...result, memory: Math.round(peak / 1e6) }
  } finally {
    clearInterval(timer)
    await browser.close()
    await started.close()
  }
}
const say = (what) => console.log(new Date().toISOString().slice(11, 19), what)
const call = (page, method, ...args) => page.evaluate(([method, args]) => window.measure[method](...args), [method, args])

say(`${name} in ${values.browser}`)
const present = await withPage((page) => call(page, 'present', payload))
say(`present editor ${JSON.stringify(present)}`)

/** Opens the song and edits its parts. `keep` makes copies of all buffers, which would count as memory of the page. */
const edited = (keep) =>
  withPage(async (page) => {
    const opening = await call(page, 'open', payload)
    say(`opened ${JSON.stringify(opening)}`)
    const others = everyPart ? Array.from({ length: opening.parts }, (_, index) => index).filter((index) => index !== opening.hook) : []
    const parts = []
    for (const index of [opening.hook, ...others]) {
      const shown = index === opening.hook ? undefined : await call(page, 'show', index)
      const edits = await call(page, 'edit', index, everyPart ? 1 : 3)
      parts.push({ index, shown, edits, kept: keep && (await call(page, 'keep', index, index === opening.hook)) })
      say(`part ${index}: ${edits.length} edits`)
    }
    return { opening, parts, song: await call(page, 'song') }
  })
const times = await edited(false)
say(`highest memory ${times.memory} MB`)
const { song, parts } = await edited(true)
writeFileSync(join(out, 'case.json'), JSON.stringify({ name, payload, song, parts: parts.map(({ kept }) => kept) }))
delete times.song
times.mixer = parts.map(({ kept }) => ({ index: kept.index, mixer: kept.mixer, played: kept.played }))
writeFileSync(join(out, 'times.json'), JSON.stringify({ case: name, browser: values.browser, present, ...times }))
say('done')
server.close()
