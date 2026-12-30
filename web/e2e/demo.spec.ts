import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const RENDER = 150_000
const length = (page: Page, name: string) => page.getByRole('group', { name: 'Length' }).getByText(name)
const loopLink = (page: Page) => page.getByRole('link', { name: 'Loop WAV' })

async function wav(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), loopLink(page).click()])
  return readFile(await file.path())
}

test('@core makes a loop in the browser, plays it, and makes it again', async ({ page }) => {
  test.setTimeout(RENDER * 3)
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  await page.goto('./')
  await expect(page.getByText('The generator is ready')).toBeVisible({ timeout: RENDER })

  await length(page, 'Loop').click()
  await page.getByRole('textbox', { name: 'Seed' }).fill('5')
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  const first = await wav(page)
  expect(first.subarray(0, 4).toString()).toBe('RIFF')
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

  // Only the settings are kept, and the same ones give the same file, also in a browser that has no processor for a
  // second worker.
  await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 1 }))
  await page.reload()
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  expect((await wav(page)).equals(first)).toBe(true)

  // No backend and nothing from another server.
  const own = new URL(page.url()).origin
  expect(requests.filter((url) => url.includes('/api/'))).toEqual([])
  expect(requests.filter((url) => !url.startsWith(own) && !url.startsWith('blob:'))).toEqual([])
})

/** 24 bit stereo, as numbers from -1 to 1 of the left side. */
function left(file: Buffer) {
  const frames = (file.length - 44) / 6
  return Float32Array.from({ length: frames }, (_, i) => file.readIntLE(44 + i * 6, 3) / 2 ** 23)
}

/** Half a second of a tone, 16 bit mono. */
function tone() {
  const samples = Int16Array.from({ length: 22_050 }, (_, i) => 12_000 * Math.sin(i / 8))
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + samples.byteLength, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(44_100, 24)
  header.writeUInt32LE(88_200, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(samples.byteLength, 40)
  return Buffer.concat([header, Buffer.from(samples.buffer)])
}

test('puts a voice over a beat, keeps it, and records one', async ({ page }) => {
  test.setTimeout(RENDER * 3)
  const sent: string[] = []
  page.on('request', (request) => request.method() !== 'GET' && sent.push(request.url()))
  const mix = async () => {
    const button = page.getByRole('button', { name: 'Download mix with voice' })
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
    expect(file.suggestedFilename()).toMatch(/seed5-loop-vocals\.wav$/)
    return left(await readFile(await file.path()))
  }
  await page.goto('./')
  await length(page, 'Loop').click()
  await page.getByRole('textbox', { name: 'Seed' }).fill('5')
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  const beat = left(await wav(page))

  await page.locator('input[type=file]').setInputFiles({ name: 'verse.wav', mimeType: 'audio/wav', buffer: tone() })
  await expect(page.getByText('verse.wav')).toBeVisible()
  await page.getByRole('spinbutton', { name: 'Start (seconds)' }).fill('2')
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  const first = await mix()
  expect(first.length).toBe(beat.length)
  // Both were turned down by the same factor, and only where the voice is there is more than the beat.
  const factor = first.reduce((sum, x, i) => (i < 80_000 ? sum + x * beat[i] : sum), 0) /
    beat.reduce((sum, x, i) => (i < 80_000 ? sum + x * x : sum), 0)
  const difference = (from: number, to: number) => {
    let most = 0
    for (let i = from; i < to; i++) most = Math.max(most, Math.abs(first[i] - factor * beat[i]))
    return most
  }
  expect(difference(0, 88_200)).toBeLessThan(0.001)
  expect(difference(88_200, 110_000)).toBeGreaterThan(0.1)
  expect(difference(110_300, beat.length)).toBeLessThan(0.001)

  await page.reload()
  await expect(page.getByText('verse.wav')).toBeVisible({ timeout: RENDER })
  await page.getByRole('button', { name: 'Remove voice' }).click()
  await page.getByRole('button', { name: 'Yes, delete' }).click()

  await page.getByRole('button', { name: 'Record', exact: true }).click()
  await expect(page.getByText('Recording. It ends')).toBeVisible()
  await page.waitForTimeout(2500)
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await expect(page.getByText('Recording, 0:0')).toBeVisible()
  const start = Number(await page.getByRole('spinbutton', { name: 'Start (seconds)' }).inputValue())
  expect(Math.abs(start)).toBeLessThan(0.6)
  await mix()
  expect(sent).toEqual([])
})

test('gives the loop of a song long before the song', async ({ page }) => {
  test.setTimeout(RENDER * 2)
  await page.goto('./')
  await page.getByRole('radio', { name: /^Hard Experimental Trap/ }).check()
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  await expect(page.getByRole('link', { name: 'Song WAV' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  // The tempo and key of the seed are known with the loop: its name and a voice over it depend on them.
  await expect(loopLink(page)).toHaveAttribute('download', /^hard-weight-draft-\d+bpm-[A-G](sharp)?-seed\d+-2min-loop\.wav$/)
  await page.locator('input[type=file]').setInputFiles({ name: 'verse.wav', mimeType: 'audio/wav', buffer: tone() })
  await expect(page.getByText('verse.wav')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Song WAV' })).toBeVisible({ timeout: RENDER })
  // The loop that was started goes on, with its voice.
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await expect(page.getByText('verse.wav')).toBeVisible()
})

test('offers loops and songs of two minutes', async ({ page }) => {
  await page.goto('./')
  await expect(length(page, '2 min')).toBeVisible()
  await expect(length(page, '3 min')).toHaveCount(0)
})

test('@phone fits the screen', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Make song' })).toBeVisible()
  const width = page.viewportSize()!.width
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
})
