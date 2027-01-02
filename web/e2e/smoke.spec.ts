import { expect, test, type Page } from '@playwright/test'
import { existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { choose, type } from './form.ts'

/** One pass over everything a person tries first, on the stack as it is started for use: .github/workflows/first-start.yml. */

const saved = (page: Page) => page.getByRole('region', { name: 'Saved songs' })
const loopLink = (page: Page) => page.getByRole('link', { name: 'Loop WAV' })
const openTab = (page: Page, name: string) => page.getByRole('tab', { name }).click()
const { SAVED_DIR, OLD_SONG } = process.env

/** The loop that the tests share. A test that runs alone makes it. */
let address: string | undefined

async function openLoop(page: Page) {
  await page.goto(address ?? '/')
  if (!address) {
    await choose(page, 'Length', 'Loop')
    await type(page, 'Seed', '5')
    await page.getByRole('button', { name: 'Make song' }).click()
  }
  await expect(loopLink(page)).toBeVisible({ timeout: 180_000 })
  address = page.url()
}

async function download(page: Page, click: () => Promise<unknown>) {
  const [file] = await Promise.all([page.waitForEvent('download'), click()])
  return { name: file.suggestedFilename(), content: await readFile(await file.path()) }
}

/** The loudest 16 bit sample, from 0 to 1. */
function peak(wav: Buffer) {
  expect(wav.subarray(0, 4).toString()).toBe('RIFF')
  let most = 0
  for (let at = 44; at + 1 < wav.length; at += 2) most = Math.max(most, Math.abs(wav.readInt16LE(at)))
  return most / 32_768
}

async function deleteSaved(page: Page) {
  const songs = saved(page).getByRole('listitem')
  const before = await songs.count()
  await saved(page).getByRole('button', { name: /^Delete/ }).first().click()
  await saved(page).getByRole('button', { name: 'Yes, delete' }).click()
  await expect(songs).toHaveCount(before - 1)
}

test.beforeEach(() => test.setTimeout(300_000))

test('a song saved by the version before is still there', async ({ page }) => {
  test.skip(!OLD_SONG, 'the workflow makes one')
  await page.goto('/')
  await openTab(page, 'Saved (1)')
  await expect(saved(page).getByRole('listitem')).toHaveCount(1)
  await saved(page).getByRole('button', { name: /^Play/ }).click()
  await expect(saved(page).getByRole('button', { name: /^Stop/ })).toBeVisible()
  expect(peak((await download(page, () => saved(page).getByRole('link', { name: /WAV/ }).click())).content)).toBeGreaterThan(0.1)
  await deleteSaved(page)
})

test('generate and play', async ({ page }) => {
  await openLoop(page)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByText(/^0:0[1-9] \/ 0:\d\d$/)).toBeVisible()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  expect(peak((await download(page, () => loopLink(page).click())).content)).toBeGreaterThan(0.1)
})

test('ratings', async ({ page }) => {
  await openLoop(page)
  const yes = page.getByRole('group', { name: 'Do you like this song?' }).getByRole('button', { name: 'Yes' })
  await yes.click()
  await expect(yes).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(yes).toHaveAttribute('aria-pressed', 'true')
  const file = await download(page, () => page.getByRole('link', { name: 'Download all ratings' }).click())
  expect(JSON.parse(file.content.toString()).ratings).toHaveLength(1)
})

test('vocals, from a microphone', async ({ page }) => {
  await openLoop(page)
  await openTab(page, 'Lyrics and vocals')
  await page.getByRole('button', { name: 'Record', exact: true }).click()
  await expect(page.getByText('Recording. It ends')).toBeVisible()
  await page.waitForTimeout(2500)
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await expect(page.getByText('Recording, 0:0')).toBeVisible()
  const mix = await download(page, () => page.getByRole('button', { name: 'Download mix with voice' }).click())
  expect(mix.name).toMatch(/seed5-loop-vocals\.wav$/)
  expect(peak(mix.content)).toBeGreaterThan(0.1)
})

test('lyrics', async ({ page }) => {
  await openLoop(page)
  await openTab(page, 'Lyrics and vocals')
  const text = page.getByRole('textbox', { name: 'Hook at 0:00' })
  await text.fill('sokaklar karanlık\nbiz bunu yarattık')
  const bars = page.getByRole('list', { name: 'Bars of Hook at 0:00' }).getByRole('listitem')
  await expect(bars.nth(0)).toContainText('6 syllables')
  await expect(bars.nth(1)).toContainText('strong rhyme of 3 syllables with bar 1')
  // They belong to a saved song, so it is saved with them.
  await page.getByRole('button', { name: 'Save song and lyrics' }).click()
  await expect(page.getByText('Saved with the song')).toBeVisible()
  await page.reload()
  await expect(text).toHaveValue(/yarattık/)
  await openTab(page, 'Saved')
  await deleteSaved(page)
})

test('save and delete', async ({ page }) => {
  await openLoop(page)
  const folders = () => (SAVED_DIR && existsSync(SAVED_DIR) ? readdirSync(SAVED_DIR).length : 0)
  const before = folders()
  await page.getByRole('button', { name: 'Save song' }).click()
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled()
  await openTab(page, 'Saved')
  await expect(saved(page).getByRole('button', { name: /^Play/ }).first()).toBeVisible()
  if (SAVED_DIR) expect(folders()).toBe(before + 1)
  await deleteSaved(page)
  if (SAVED_DIR) expect(folders()).toBe(before)
})

test('editor', async ({ page }) => {
  await openLoop(page)
  const original = await download(page, () => page.getByRole('link', { name: 'MIDI' }).click())
  await page.getByRole('button', { name: 'Edit drums and 808' }).click()
  const editor = page.getByRole('tabpanel', { name: 'Editor' })
  const drums = editor.getByRole('group', { name: 'Drums', exact: true })
  await drums.getByRole('button', { name: /^Kick, .*velocity/ }).first().click({ timeout: 120_000 })
  await expect(page.getByText('Preview of Hook')).toBeVisible({ timeout: 120_000 })
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled()
  await play.click()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await editor.getByRole('button', { name: 'Make a new song' }).click()
  await expect(page.getByText('seed 5 · Loop · edited')).toBeVisible({ timeout: 120_000 })
  await expect(loopLink(page)).toBeVisible({ timeout: 120_000 })
  const edited = await download(page, () => page.getByRole('link', { name: 'MIDI' }).click())
  expect(edited.content.equals(original.content)).toBe(false)
})
