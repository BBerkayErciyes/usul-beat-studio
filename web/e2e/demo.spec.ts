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

  // Only the settings are kept, and the same ones give the same file.
  await page.reload()
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  expect((await wav(page)).equals(first)).toBe(true)

  // No backend and nothing from another server.
  const own = new URL(page.url()).origin
  expect(requests.filter((url) => url.includes('/api/'))).toEqual([])
  expect(requests.filter((url) => !url.startsWith(own) && !url.startsWith('blob:'))).toEqual([])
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
  await expect(page.getByRole('link', { name: 'Song WAV' })).toBeVisible({ timeout: RENDER })
  // The loop that was started goes on.
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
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
