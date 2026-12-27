import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { BROKEN_SEED, expectReady, make, makeAndOpen, SLOW_SEED } from './page.ts'

const play = (page: Page) => page.getByRole('button', { name: 'Play', exact: true })
const stop = (page: Page) => page.getByRole('button', { name: 'Stop', exact: true })
const playheadIn = (page: Page, bar: number) => page.locator(`[data-playhead="${bar - 1}"][data-on]`)

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze()
  const serious = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')
  expect(serious.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(' ')}`)).toEqual([])
}

test('makes a 9/8 beat, plays it in a loop and downloads both files', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))

  await page.goto('/')
  await expectAccessible(page)
  await makeAndOpen(page, { rhythm: /9\/8/, seed: SLOW_SEED })
  // This text only comes through the event stream, so the proxy does not hold events back.
  await expect(page.getByRole('main').getByText('Rendering the sound')).toBeVisible()
  await expectAccessible(page)
  await expectReady(page)
  await expect(page.getByText('No musician has reviewed this pattern yet.')).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Start at bar 8, fill' }).click()
  await play(page).click()
  await expect(playheadIn(page, 8)).toBeAttached()
  await expect(page.locator('[data-hit]').first()).toBeAttached()
  await expect(playheadIn(page, 1)).toBeAttached()
  await stop(page).click()
  await expect(page.locator('[data-playhead][data-on]')).toHaveCount(0)

  for (const [link, name, start] of [
    ['Download MIDI', /\.mid$/, 'MThd'],
    ['Download WAV', /\.wav$/, 'RIFF'],
  ] as const) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: link }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(name)
    expect(readFileSync(await download.path()).subarray(0, 4).toString('latin1')).toBe(start)
  }
  expect(problems).toEqual([])
})

test('another take keeps the settings, and an earlier beat can be opened again', async ({ page }) => {
  await page.goto('/')
  await makeAndOpen(page, { rhythm: /4\/4/, seed: 201 })
  await expectReady(page)
  await expect(page.getByText('Kick', { exact: true }).first()).toBeVisible()
  const first = page.url()
  await play(page).click()
  await expect(playheadIn(page, 1)).toBeAttached()

  await page.getByRole('button', { name: 'Another take' }).click()
  await expect(page).not.toHaveURL(first)
  await expectReady(page)
  // The first beat does not go on playing.
  await expect(stop(page)).toHaveCount(0)
  await expect(page.getByText('density 0.50, variation 0.40, groove 0.50')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Lock this seed' })).toBeVisible()

  await page.getByRole('button', { name: /^Open 4\/4 .* seed 201 / }).first().click()
  await expect(page).toHaveURL(first)
  await expect(page.getByText('Locked in the settings')).toBeVisible()
  await page.reload()
  await expectReady(page)
})

test('can be used with the keyboard, in Turkish too', async ({ page }) => {
  await page.goto('/')
  await makeAndOpen(page, { rhythm: /9\/8/, seed: 7 })
  await expectReady(page)

  await page.keyboard.press('Space')
  await expect(stop(page)).toBeVisible()
  await page.keyboard.press('Space')
  await expect(play(page)).toBeVisible()
  await page.getByRole('textbox', { name: 'Tempo' }).focus()
  await page.keyboard.press('Space')
  await expect(play(page)).toBeVisible()
  // After a mouse click on a button, space still plays.
  await page.getByRole('button', { name: 'Start at bar 3' }).click()
  await page.keyboard.press('Space')
  await expect(playheadIn(page, 3)).toBeAttached()
  await page.keyboard.press('Space')
  await expect(play(page)).toBeVisible()
  await page.getByRole('button', { name: 'Start at bar 1' }).click()
  // A button that was reached with the keyboard takes the key for itself, once.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Start at bar 2' })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(page.getByRole('button', { name: 'Start at bar 2' })).toHaveAttribute('aria-pressed', 'true')
  await expect(play(page)).toBeVisible()
  await play(page).focus()
  await page.keyboard.press('Space')
  await expect(playheadIn(page, 2)).toBeAttached()
  await page.keyboard.press('Space')
  await expect(play(page)).toBeVisible()

  await page.getByRole('button', { name: 'Türkçe' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr')
  await expect(page.getByRole('button', { name: 'Çal', exact: true })).toBeVisible()
  await expectAccessible(page)
})

test('says why a beat failed and offers another one', async ({ page }) => {
  await page.goto('/')
  await makeAndOpen(page, { rhythm: /9\/8/, seed: BROKEN_SEED })
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('The sound could not be rendered')
  await expect(alert).toContainText('RENDERING_FAILED')
  await expectAccessible(page)
  await alert.getByRole('button', { name: 'Another take' }).click()
  await expectReady(page)
})

test('refuses a tempo outside the range before it is sent', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Tempo' }).fill('500')
  await page.getByRole('button', { name: 'Make beat' }).click()
  await expect(page.getByText(/^Enter a whole number from/)).toBeVisible()
  await expect(page).not.toHaveURL(/beat=/)
})

for (const width of [1440, 1024, 390]) {
  test(`fits a window of ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Make beat' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

test('says that the backend is away and goes on when it is back', async ({ page }) => {
  const container = process.env.BACKEND_CONTAINER
  test.skip(!container, 'BACKEND_CONTAINER is not set, use e2e/run.py')
  test.setTimeout(150_000)
  const alert = page.getByRole('alert')

  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Make beat' })).toBeVisible()
  execFileSync('docker', ['stop', '--time', '5', container!])
  try {
    await make(page, { rhythm: /9\/8/, seed: 8 })
    await expect(alert).toContainText('The server does not answer')
    await expect(page.getByRole('textbox', { name: 'Seed' })).toHaveValue('8')
    await page.reload()
    await expect(alert).toContainText('The server does not answer')
    await expectAccessible(page)
  } finally {
    execFileSync('docker', ['start', container!])
  }
  // The page asks again by itself.
  await expect(page.getByRole('button', { name: 'Make beat' })).toBeVisible({ timeout: 90_000 })
  await expect(alert).toHaveCount(0)
})
