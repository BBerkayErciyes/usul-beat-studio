import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'

/** A song is rendered with all its stems, which takes some minutes. */
const SONG_TIMEOUT = 360_000

const length = (page: Page, name: string) => page.getByRole('group', { name: 'Length' }).getByText(name)
const seedField = (page: Page) => page.getByRole('textbox', { name: 'Seed' })
const tempoField = (page: Page) => page.getByRole('textbox', { name: 'BPM' })
const stop = (page: Page) => page.getByRole('button', { name: 'Stop' })

async function make(page: Page, chosen: 'Loop' | '2 min', seed: string) {
  await page.goto('/')
  await length(page, chosen).click()
  await tempoField(page).fill('144')
  await page.getByRole('combobox', { name: 'Key' }).selectOption('F')
  await seedField(page).fill(seed)
  await page.getByRole('button', { name: 'Make song' }).click()
}

async function download(page: Page, name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name }).click()])
  return { name: file.suggestedFilename(), content: await readFile(await file.path()) }
}

const accessibility = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations

test('makes a loop, plays it and gives its files', async ({ page }) => {
  await make(page, 'Loop', '5')
  await expect(page.getByRole('link', { name: 'Loop WAV' })).toBeVisible({ timeout: 120_000 })
  await expect(page.getByText('144 BPM · F harmonic minor · seed 5 · Loop')).toBeVisible()

  await page.getByRole('button', { name: 'Play' }).click()
  await expect(stop(page)).toBeVisible()
  await stop(page).click()
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible()

  const wav = await download(page, 'Loop WAV')
  expect(wav.name).toBe('dark-atmos-draft-144bpm-F-seed5-loop.wav')
  expect(wav.content.subarray(0, 4).toString()).toBe('RIFF')
  expect((await download(page, 'MIDI')).content.subarray(0, 4).toString()).toBe('MThd')
  expect((await download(page, 'Stems (ZIP)')).content.subarray(0, 2).toString()).toBe('PK')
  expect(await accessibility(page)).toEqual([])
})

test('makes a full song, and switches between it and its loop', async ({ page }) => {
  test.setTimeout(SONG_TIMEOUT + 60_000)
  await make(page, '2 min', '6')
  await expect(page.getByRole('link', { name: 'Song WAV' })).toBeVisible({ timeout: SONG_TIMEOUT })
  await expect(page.getByRole('link', { name: 'Loop WAV' })).toBeVisible()

  const parts = page.getByRole('group', { name: 'Parts of the song' })
  await expect(parts.getByRole('button')).toHaveCount(8)
  await parts.getByRole('button').nth(1).click()
  await expect(stop(page)).toBeVisible()
  await expect(page.getByText(/^0:\d\d \/ [12]:\d\d$/)).toBeVisible()

  await page.getByRole('group', { name: 'What to play' }).getByText('Loop').click()
  await expect(parts).toBeHidden()
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(stop(page)).toBeVisible()

  // The song stays at its address, and its settings can be used again.
  await page.reload()
  await page.getByRole('button', { name: 'Use these settings' }).click()
  await expect(seedField(page)).toHaveValue('6')
  expect(await accessibility(page)).toEqual([])
})

test('shows the song and the settings side by side on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Make song' })).toBeVisible()
  const main = (await page.getByRole('main').boundingBox())!
  const side = (await page.getByRole('complementary').boundingBox())!
  expect(main.x).toBe(0)
  expect(main.width).toBeGreaterThan(900)
  expect([side.x, side.y]).toEqual([main.width, 0])
})

test('does not send a tempo outside the style', async ({ page }) => {
  await page.goto('/')
  await tempoField(page).fill('100')
  await expect(page.getByText('Enter a whole number from 136 to 152, or nothing.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Make song' })).toBeDisabled()
})

test('speaks Turkish, and fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Türkçe' }).click()
  await expect(page.getByRole('button', { name: 'Şarkı yap' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(await accessibility(page)).toEqual([])
})

test('says when the server cannot be reached, and goes on when it is back', async ({ page }) => {
  const backend = process.env.BACKEND_CONTAINER
  test.skip(!backend, 'e2e/run.py names the container')
  execSync(`docker stop ${backend}`)
  try {
    await page.goto('/')
    await expect(page.getByRole('alert')).toContainText('The server cannot be reached')
  } finally {
    execSync(`docker start ${backend}`)
  }
  await expect(page.getByRole('button', { name: 'Make song' })).toBeVisible({ timeout: 90_000 })
})
