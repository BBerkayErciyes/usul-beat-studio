import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectReady, makeAndOpen } from './page.ts'
import { differenceTo, recordPreviews, settledPreview } from './preview.ts'

/** The worker mixes with 64 bit and stores 24 bit, the browser mixes with 32 bit. */
const ROUNDING = 1e-5

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
const cell = (page: Page, stroke: string, tick: number) =>
  page.locator(`[data-cell="${stroke}"][data-grid-tick="${tick}"]`)
const marks = (page: Page) => page.locator('[data-cell][aria-pressed="true"]')
const beatOf = (page: Page) => new URL(page.url()).searchParams.get('beat')!

async function openEditor(page: Page, rhythm: RegExp, seed: number): Promise<string> {
  await page.goto('/')
  await makeAndOpen(page, { rhythm, seed })
  await expectReady(page)
  await button(page, 'Edit').click()
  await expect(page.getByRole('heading', { name: /^Edit / })).toBeVisible()
  await settledPreview(page)
  return beatOf(page)
}

async function save(page: Page, parent: string): Promise<string> {
  await button(page, 'Save as new beat').click()
  await expect(page).not.toHaveURL(new RegExp(parent))
  await expectReady(page)
  return beatOf(page)
}

test.beforeEach(({ page }) => recordPreviews(page))

for (const [name, rhythm, seed] of [
  ['9/8', /9\/8/, 7],
  ['4/4', /4\/4/, 393],
] as const) {
  test(`the preview of an unchanged ${name} beat is the WAV file of the worker`, async ({ page }) => {
    const beat = await openEditor(page, rhythm, seed)
    const { frames, largest } = await differenceTo(page, beat)
    expect(frames[0]).toBe(frames[1])
    expect(largest).toBeLessThan(ROUNDING)
    await expectAccessible(page)
  })
}

test('edits with the mouse, undoes, saves a new beat and opens it from the list', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
  const parent = await openEditor(page, /9\/8/, 7)
  const before = await marks(page).count()

  await cell(page, 'ka', 120).click()
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-label', 'Ka, bar 1, beat 1.5, normal')
  await cell(page, 'tek', 240).click({ modifiers: ['Shift'] })
  await expect(cell(page, 'tek', 240)).toHaveAttribute('aria-label', /strong$/)
  await expect(marks(page)).toHaveCount(before + 2)
  await button(page, 'Undo').click()
  await expect(marks(page)).toHaveCount(before + 1)
  await button(page, 'Redo').click()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+Shift+Z')
  await expect(marks(page)).toHaveCount(before + 2)

  await page.getByText('Strength', { exact: true }).click()
  await cell(page, 'ka', 120).click()
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-label', /strong$/)
  await page.getByText('Add and remove', { exact: true }).click()

  await expect(page.getByText(/main stroke of the usul is missing/)).toHaveCount(0)
  await cell(page, 'dum', 0).click()
  await expect(page.getByText(/main stroke of the usul is missing/)).toBeVisible()
  await expectAccessible(page)

  await settledPreview(page)
  const saved = await save(page, parent)
  const { largest } = await differenceTo(page, saved)
  expect(largest).toBeLessThan(ROUNDING)

  for (const [link, start] of [
    ['Download MIDI', 'MThd'],
    ['Download WAV', 'RIFF'],
  ]) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: link }).click(),
    ])
    expect(download.suggestedFilename()).toContain(`-edit-${saved.slice(0, 8)}`)
    expect(readFileSync(await download.path()).subarray(0, 4).toString('latin1')).toBe(start)
  }

  await button(page, 'Open the original').click()
  await expect(page).toHaveURL(new RegExp(parent))
  await expectReady(page)
  await button(page, /^Open 9\/8 .* Edited, /).first().click()
  await expect(page).toHaveURL(new RegExp(saved))
  await button(page, 'Edit').click()
  await expect(marks(page)).toHaveCount(before + 1)
  await expect(cell(page, 'dum', 0)).toHaveAttribute('aria-pressed', 'false')
  expect(problems).toEqual([])
})

test('the loop goes on without a jump while a stroke is changed', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  await button(page, 'Play').click()
  await expect(page.locator('[data-playhead="0"][data-on]')).toBeAttached()
  // Reads the place of the playhead in every frame and keeps the largest step.
  await page.evaluate(() => {
    const state = { last: -1, largest: 0, back: 0 }
    Object.assign(window, { playheadSteps: state })
    const read = () => {
      const line = document.querySelector<HTMLElement>('[data-playhead][data-on]')
      if (line) {
        const at = Number(line.dataset.playhead) + parseFloat(line.style.left) / 100
        if (state.last >= 0 && at < state.last) state.back += 1
        state.last = at
      }
      requestAnimationFrame(read)
    }
    read()
  })
  for (const tick of [120, 360, 600]) {
    await cell(page, 'ka', 2160 * 3 + tick).click()
    await settledPreview(page)
  }
  const { back } = await page.evaluate(() => (window as unknown as { playheadSteps: { back: number } }).playheadSteps)
  expect(back).toBe(0)
  await button(page, 'Stop').click()
})

test('works with the keyboard only', async ({ page }) => {
  await openEditor(page, /4\/4/, 393)
  await cell(page, 'dum', 0).focus()
  for (const key of ['ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowRight']) await page.keyboard.press(key)
  const target = page.locator('[data-cell="open_hat"]:focus')
  await expect(target).toHaveAttribute('data-grid-tick', '360')
  await page.keyboard.press('Enter')
  await expect(target).toHaveAttribute('aria-label', 'Open hat, bar 1, beat 1.75, normal')
  await page.keyboard.press('1')
  await expect(target).toHaveAttribute('aria-label', /soft$/)
  await page.keyboard.press('Space')
  await expect(button(page, 'Stop')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(button(page, 'Play')).toBeVisible()
  await expect(target).toHaveAttribute('aria-pressed', 'true')
})

test('a fast hit between two steps can be changed and removed', async ({ page }) => {
  await openEditor(page, /4\/4/, 393)
  const roll = page.locator('[data-between]').first()
  const tick = await roll.getAttribute('data-grid-tick')
  const stroke = (await roll.getAttribute('data-cell'))!
  await page.getByText('Strength', { exact: true }).click()
  const label = await cell(page, stroke, Number(tick)).getAttribute('aria-label')
  await cell(page, stroke, Number(tick)).click()
  await expect(cell(page, stroke, Number(tick))).not.toHaveAttribute('aria-label', label!)
  await page.getByText('Add and remove', { exact: true }).click()
  await cell(page, stroke, Number(tick)).click()
  await expect(cell(page, stroke, Number(tick))).toHaveCount(0)
})

test('asks before unsaved changes are lost', async ({ page }) => {
  const beat = await openEditor(page, /9\/8/, 7)
  await cell(page, 'ka', 120).click()
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?' })

  await page.goBack()
  await expect(dialog).toBeVisible()
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Keep editing' }).click()
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Close').click()
  await page.keyboard.press('Escape')
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-pressed', 'true')

  const closing = page.waitForEvent('dialog')
  const reload = page.reload().catch(() => {})
  const warning = await closing
  expect(warning.type()).toBe('beforeunload')
  await warning.accept()
  await reload
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-pressed', 'false')

  await cell(page, 'ka', 120).click()
  await page.goBack()
  await dialog.getByRole('button', { name: 'Discard changes' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`beat=${beat}$`))
  await expectReady(page)
})

test('a beat from before the event list opens, plays and says why it cannot be edited', async ({ page }) => {
  await page.route('**/artifacts/metadata', async (route) => {
    const response = await route.fetch()
    const file = await response.json()
    for (const name of ['format_version', 'events', 'mix', 'edit']) delete file[name]
    await route.fulfill({ response, json: file })
  })
  await page.goto('/')
  await makeAndOpen(page, { rhythm: /9\/8/, seed: 7 })
  await expectReady(page)
  await expect(page.getByText(/^This beat cannot be edited/)).toBeVisible()
  await expect(button(page, 'Edit')).toHaveCount(0)
})

test('a save that failed is sent again with the same key', async ({ page }) => {
  const parent = await openEditor(page, /9\/8/, 7)
  await cell(page, 'ka', 120).click()
  const keys: string[] = []
  await page.route('**/edits', async (route) => {
    keys.push(route.request().headers()['idempotency-key'])
    // The first answer gets lost after the server has made the beat.
    const response = await route.fetch()
    if (keys.length === 1) await route.abort()
    else await route.fulfill({ response })
  })
  await button(page, 'Save as new beat').click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('The server does not answer')
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-pressed', 'true')
  await alert.getByRole('button', { name: 'Try again' }).click()
  await expect(page).not.toHaveURL(new RegExp(parent))
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
})

for (const width of [1440, 1024, 390]) {
  test(`the edit view fits a window of ${width} px, with cells to hit`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await openEditor(page, /4\/4/, 393)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const box = await cell(page, 'tek', 120).boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(24)
    expect(box!.height).toBeGreaterThanOrEqual(24)
    await expectAccessible(page)
  })
}
