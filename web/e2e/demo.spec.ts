import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { beatOf, button, cell, marks } from './editor.ts'
import {
  chooseLearnedDrums,
  download,
  expectAccessible,
  expectReady,
  makeAndOpen,
  overlappingTexts,
} from './page.ts'
import { recordPreviews, settledPreview } from './preview.ts'
import { expectPlaying, listenToSpeakers } from './speakers.ts'

const WEB = join(import.meta.dirname, '..')
const WORKER = join(WEB, '../worker')
const LIMITS = { megabytes: 15, firstBeat: 10_000, laterBeat: 2_000 }
/** Beats for each rhythm in the byte comparison. */
const SETS = process.env.DEMO_SETS ?? '10'

const python = (...command: string[]) =>
  execFileSync(process.env.UV ?? 'uv', ['run', '--locked', ...command], {
    cwd: WORKER,
    encoding: 'utf8',
    maxBuffer: 2 ** 26,
  })
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const ready = (page: Page) => page.getByText('The generator is ready')

// The tests with the tag @core also run in Firefox and WebKit, see playwright.demo.config.ts.

/** Problems of the page, and every request that leaves the demo. */
let problems: string[]

test.beforeEach(async ({ page, baseURL }) => {
  problems = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(baseURL!) && !url.startsWith('blob:')) problems.push(`asked for ${url}`)
  })
})

/** The largest difference between two 24 bit files with a header of 44 bytes. */
function largestDifference(one: Buffer, other: Buffer): number {
  expect(one.length).toBe(other.length)
  expect(one.subarray(0, 44).equals(other.subarray(0, 44))).toBe(true)
  let largest = 0
  for (let at = 44; at + 3 <= one.length; at += 3) {
    largest = Math.max(largest, Math.abs(one.readIntLE(at, 3) - other.readIntLE(at, 3)))
  }
  return largest / (2 ** 23 - 1)
}

test('Python in the browser makes the same bytes as Python in the worker', { tag: '@core' }, async ({ page }) => {
  // DEMO_SETS=100 compares 50 beats with learned drums.
  test.setTimeout(60_000 + Number(SETS) * 6_000)
  const reference = JSON.parse(python('python', 'tools/demo_reference.py', SETS)) as {
    python: string
    cases: { message: string; kit: string; midi: string; file: string }[]
  }
  const script = readdirSync(join(WEB, 'dist-demo/assets')).find((name) => name.startsWith('generator.worker'))
  await page.goto('./')
  const made = await page.evaluate(
    async ({ cases, script }) => {
      const data = await (await fetch('demo.json')).json()
      const address = (path: string) => new URL(path, document.baseURI).href
      const worker = new Worker(address(`assets/${script}`), { type: 'module' })
      const answer = (type: string) =>
        new Promise<MessageEvent['data']>((resolve, reject) => {
          worker.onmessage = ({ data }) => {
            if (data.type === type) resolve(data)
            else if (data.type !== 'progress') reject(new Error(JSON.stringify(data)))
          }
        })
      const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
          byte.toString(16).padStart(2, '0'),
        ).join('')
      const started = answer('ready')
      worker.postMessage({
        type: 'start',
        python: address(data.python.path),
        core: address(data.core),
        bytes: data.python.bytes,
      })
      await started
      const results: { midi: string; file: string }[] = []
      for (const [id, { message, kit }] of cases.entries()) {
        const result = answer('made')
        worker.postMessage({ type: 'make', id, message, kit })
        const { midi, file } = await result
        results.push({ midi: await hash(midi), file: await hash(new TextEncoder().encode(file)) })
      }
      return results
    },
    { cases: reference.cases, script },
  )
  expect(made).toEqual(reference.cases.map(({ midi, file }) => ({ midi, file })))
  console.log(`${made.length} beats are identical to Python ${reference.python}`)
})

for (const [name, rhythm, seed, usul, style] of [
  ['9/8', /9\/8/, 7, 'roman-9-8-2223', null],
  ['4/4', /4\/4/, 393, 'darbuka-4-4-maqsum', null],
  ['4/4', /4\/4/, 394, 'darbuka-4-4-maqsum', 'Funk'],
] as const) {
  const drums = style ? ` with learned drums` : ''
  const title = `makes, plays, edits, saves, reloads and downloads a ${name} beat${drums}`
  test(title, { tag: '@core' }, async ({ page }) => {
    await recordPreviews(page)
    await listenToSpeakers(page)
    await page.goto('./')
    if (style) await chooseLearnedDrums(page, style)
    await makeAndOpen(page, { rhythm, seed })
    await expectReady(page)
    await expectAccessible(page)
    const parent = beatOf(page)
    await button(page, 'Play').click()
    await expectPlaying(page)
    await button(page, 'Stop').click()

    // The same beat from the command line. The browser mixes with 32 bit, so its samples may differ a little.
    const directory = mkdtempSync(join(tmpdir(), 'usul-demo-'))
    const bpm = await page.getByRole('textbox', { name: 'Tempo' }).inputValue()
    const parameters = { usul, tempo: bpm, 'tempo-unit': 'quarter', seed, density: 0.5, variation: 0.4, groove: 0.5 }
    const learned = style ? { drums: 'learned', 'drum-style': style.toLowerCase() } : {}
    const options = Object.entries({ ...parameters, ...learned, out: directory }).flatMap(([name, value]) => [
      `--${name}`,
      `${value}`,
    ])
    python('usul-beat', 'generate', ...options)
    const fromWorker = (ending: string) =>
      readFileSync(join(directory, readdirSync(directory).find((file) => file.endsWith(ending))!))
    const [midi, wav] = [await download(page, 'Download MIDI'), await download(page, 'Download WAV')]
    // The command line adds the style to its own name, the studio does not.
    expect(midi.name).toBe(`${usul}-${bpm}-quarter-seed${seed}.mid`)
    expect(sha256(midi.data)).toBe(sha256(fromWorker('.mid')))
    expect(largestDifference(wav.data, fromWorker('.wav'))).toBeLessThan(1e-5)

    await button(page, 'Edit').click()
    await settledPreview(page)
    const before = await marks(page).count()
    const free = cell(page, 'ka', 120)
    await expect(free).toHaveAttribute('aria-pressed', 'false')
    await free.click()
    // The editor plays the mix that the browser makes itself.
    await settledPreview(page)
    await button(page, 'Play').click()
    await expectPlaying(page)
    await button(page, 'Stop').click()
    await page.getByLabel('Darbuka tuning').fill('1.5')
    await page.getByRole('radio', { name: 'Dry darbuka' }).check({ force: true })
    await expectAccessible(page)
    await button(page, 'Save as new beat').click()
    await expect(page).not.toHaveURL(new RegExp(parent))
    await expectReady(page)
    const saved = beatOf(page)

    await page.reload()
    await expectReady(page)
    expect(beatOf(page)).toBe(saved)
    const [editedMidi, editedWav] = [await download(page, 'Download MIDI'), await download(page, 'Download WAV')]
    expect(editedMidi.name).toBe(`${usul}-${bpm}-quarter-seed${seed}-edit-${saved.slice(0, 8)}.mid`)
    expect(editedMidi.data.subarray(0, 4).toString('latin1')).toBe('MThd')
    expect(editedMidi.data.equals(midi.data)).toBe(false)
    expect(editedWav.data.length).toBe(wav.data.length)

    await button(page, 'Edit').click()
    await expect(marks(page)).toHaveCount(before + 1)
    await expect(page.getByLabel('Darbuka tuning')).toHaveValue('1.5')
    await expect(page.getByRole('radio', { name: 'Dry darbuka' })).toBeChecked()
    await button(page, 'Close').click()
    await page.getByRole('button', { name: new RegExp(`^Open ${name} .* seed ${seed}`) }).last().click()
    await expect.poll(() => beatOf(page)).toBe(parent)
    await expectReady(page)
    expect(problems).toEqual([])
  })
}

test('plays an example while Python is loading, and says how far it is', { tag: '@core' }, async ({ page }) => {
  await listenToSpeakers(page)
  let letGo = () => {}
  const held = new Promise<void>((resolve) => (letGo = resolve))
  await page.route('**/pyodide.asm.wasm', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('./')
  await expect(page.getByText(/^Python is loading, [1-9]\d?%$/)).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: /^Darbuka 4\/4/ }).click()
  await expectReady(page)
  await button(page, 'Play').click()
  await expectPlaying(page)
  await button(page, 'Stop').click()
  await expect(ready(page)).toHaveCount(0)

  // A beat that is asked for now waits for Python.
  await makeAndOpen(page, { rhythm: /9\/8/ })
  await expect(page.getByRole('main').getByText('Waiting for the generator')).toBeVisible()
  letGo()
  await expectReady(page)
  await expect(ready(page)).toBeVisible()
  expect(problems).toEqual([])
})

test('says that Python could not be loaded, and tries again', { tag: '@core' }, async ({ page }) => {
  await page.route('**/pyodide.asm.wasm', (route) => route.abort())
  await page.goto('./')
  const introduction = page.getByRole('region', { name: 'Demo without a server' })
  await expect(introduction.getByText('Python could not be loaded')).toBeVisible()
  await makeAndOpen(page, { rhythm: /9\/8/, seed: 7 })
  await expect(page.getByRole('alert')).toContainText('Python could not be loaded')
  await expectAccessible(page)
  await page.unroute('**/pyodide.asm.wasm')
  await introduction.getByRole('button', { name: 'Try again' }).click()
  await expect(ready(page)).toBeVisible()
  await page.getByRole('alert').getByRole('button', { name: 'Try again' }).click()
  await expectReady(page)
  await expect(page.getByText('7', { exact: true }).first()).toBeVisible()
})

test('a beat of another browser is not there', async ({ page }) => {
  await page.goto('./?beat=5f0c1c4e-0000-4000-8000-000000000001')
  await expect(page.getByRole('alert')).toContainText('This beat is not in this browser')
})

test('stays within the limits for size and time, and keeps no cookies', async ({ page }) => {
  const sizes = new Map<string, number>()
  page.on('response', async (response) => {
    const { responseBodySize } = await response.request().sizes()
    sizes.set(response.url(), responseBodySize)
  })
  const start = Date.now()
  await page.goto('./')
  const shell = Date.now() - start
  await makeAndOpen(page, { rhythm: /9\/8/ })
  await expectReady(page)
  const firstBeat = Date.now() - start
  const megabytes = [...sizes.values()].reduce((sum, size) => sum + size, 0) / 1e6
  const later: number[] = []
  for (let i = 0; i < 5; i++) {
    const before = Date.now()
    await makeAndOpen(page, { rhythm: i % 2 ? /9\/8/ : /4\/4/ })
    await expectReady(page)
    later.push(Date.now() - before)
  }
  await chooseLearnedDrums(page, 'Rock')
  for (let i = 0; i < 3; i++) {
    const before = Date.now()
    await makeAndOpen(page, { rhythm: /4\/4/ })
    await expectReady(page)
    later.push(Date.now() - before)
  }
  console.log({ shell, firstBeat, later, megabytes, files: sizes.size })
  expect([...sizes.keys()].some((url) => url.endsWith('.wasm'))).toBe(true)
  expect(megabytes).toBeLessThan(LIMITS.megabytes)
  // A machine of CI is slower than a normal desktop.
  const factor = process.env.CI ? 3 : 1
  expect(firstBeat).toBeLessThan(LIMITS.firstBeat * factor)
  expect(Math.max(...later)).toBeLessThan(LIMITS.laterBeat * factor)
  expect(await page.context().cookies()).toEqual([])
})

for (const width of [1440, 1024, 390]) {
  test(`fits a window of ${width} px in both languages`, { tag: '@core' }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('./')
    await expect(ready(page)).toBeVisible()
    for (const language of ['English', 'Türkçe']) {
      await button(page, language).click()
      expect(await overlappingTexts(page)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    await expectAccessible(page)
  })
}
