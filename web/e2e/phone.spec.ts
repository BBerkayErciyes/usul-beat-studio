import { expect, test, type Page } from '@playwright/test'
import { beatOf, button, cell } from './editor.ts'
import { download, expectAccessible, expectReady, overlappingTexts } from './page.ts'
import { recordPreviews, settledPreview } from './preview.ts'
import { expectPlaying, listenToSpeakers } from './speakers.ts'

// The static demo on a phone: its screen, and touch instead of a mouse and keys. The device comes from the project in
// playwright.demo.config.ts. An emulated phone has the screen and the touch of one, not its audio, memory or browser.

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
  await recordPreviews(page)
  await listenToSpeakers(page)
})

/** Nothing is wider than the screen, and no text lies on another one. */
async function expectFits(page: Page) {
  const { screen, content } = await page.evaluate(() => ({
    screen: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }))
  expect(content).toBeLessThanOrEqual(screen)
  expect(await overlappingTexts(page)).toEqual([])
}

async function playAndStop(page: Page) {
  await button(page, 'Play').tap()
  await expectPlaying(page)
  await button(page, 'Stop').tap()
  await expect(button(page, 'Play')).toBeVisible()
}

for (const [name, rhythm, seed] of [
  ['9/8', /9\/8/, 7],
  ['4/4', /4\/4/, 393],
] as const) {
  test(`makes, plays, edits, saves, reloads and downloads a ${name} beat by touch`, async ({ page }) => {
    await page.goto('./')
    await expect(page.getByText('The generator is ready')).toBeVisible()
    // The radio button is hidden, a finger hits its label.
    await page.locator('label', { has: page.getByRole('radio', { name: rhythm }) }).tap()
    await page.getByLabel('Lock the seed').tap()
    await page.getByRole('textbox', { name: 'Seed' }).fill(String(seed))
    const start = page.url()
    await button(page, 'Make beat').tap()
    await expect(page).not.toHaveURL(start)
    await expectReady(page)
    const parent = beatOf(page)
    await expectFits(page)
    await playAndStop(page)
    const midi = await download(page, 'Download MIDI', 'tap')

    await button(page, 'Edit').tap()
    await settledPreview(page)
    const free = cell(page, 'ka', 120)
    await expect(free).toHaveAttribute('aria-pressed', 'false')
    await free.tap()
    await expect(free).toHaveAttribute('aria-pressed', 'true')
    await settledPreview(page)
    await playAndStop(page)
    await expectFits(page)
    await expectAccessible(page)
    await button(page, 'Save as new beat').tap()
    await expect(page).not.toHaveURL(new RegExp(parent))
    await expectReady(page)
    const saved = beatOf(page)

    await page.reload()
    await expectReady(page)
    expect(beatOf(page)).toBe(saved)
    await playAndStop(page)
    const edited = await download(page, 'Download MIDI', 'tap')
    expect(edited.name).toContain(`-seed${seed}-edit-`)
    expect(edited.data.subarray(0, 4).toString('latin1')).toBe('MThd')
    expect(edited.data.equals(midi.data)).toBe(false)
    const wav = await download(page, 'Download WAV', 'tap')
    expect(wav.data.subarray(0, 4).toString('latin1')).toBe('RIFF')
    await expectFits(page)
    expect(problems).toEqual([])
  })
}
