import { expect, test, type Page } from '@playwright/test'
import { button, cell, openEditor, save } from './editor.ts'
import { chooseLearnedDrums, expectReady, makeAndOpen, overlappingTexts } from './page.ts'
import { recordPreviews } from './preview.ts'

/** This seed uses every drum that a generated 4/4 beat can have at once. It is also a long number. */
const MANY_ROWS = 4_000_000_000
const LANGUAGES = ['Türkçe', 'English']

test.beforeEach(({ page }) => recordPreviews(page))

/** Lowest and highest edge of all rows, and the smallest space between a label and a stroke on the first step. */
async function measureGrid(page: Page) {
  return page.evaluate(() => {
    const boxes = [...document.querySelectorAll('[data-row]')].map((row) => row.getBoundingClientRect())
    const ends = [...document.querySelectorAll('[data-label]')].map((label) => {
      const text = document.createRange()
      text.selectNodeContents(label)
      return text.getBoundingClientRect()
    })
    const strokes = [...document.querySelectorAll('[data-row] [data-tick] svg > *')].map((shape) =>
      shape.getBoundingClientRect(),
    )
    const spaces = ends.flatMap((label) =>
      [...boxes, ...strokes]
        .filter((box) => box.top < label.bottom && box.bottom > label.top)
        .map((box) => box.left - label.right),
    )
    return {
      rows: boxes.length,
      top: Math.min(...boxes.map((box) => box.top)),
      bottom: Math.max(...boxes.map((box) => box.bottom)),
      space: Math.min(...spaces),
    }
  })
}

test.describe('all rows of all eight bars', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  async function expectAllRows(page: Page, rows: number) {
    for (const language of LANGUAGES) {
      await button(page, language).click()
      const grid = await measureGrid(page)
      // Two lines of four bars.
      expect(grid.rows).toBe(8 * rows)
      expect(grid.top).toBeGreaterThanOrEqual(0)
      expect(grid.bottom).toBeLessThanOrEqual(900)
      expect(grid.space).toBeGreaterThanOrEqual(4)
      expect(await overlappingTexts(page)).toEqual([])
    }
  }

  test('fit into 1440 x 900: 4/4 with learned drums', async ({ page }) => {
    await page.goto('./')
    await chooseLearnedDrums(page, 'Rock')
    await makeAndOpen(page, { rhythm: /4\/4/, seed: MANY_ROWS })
    await expectReady(page)
    await expectAllRows(page, 6)
  })

  for (const { name, rhythm, seed, rows, added, rowsAfter } of [
    { name: '9/8', rhythm: /9\/8/, seed: MANY_ROWS, rows: 3, added: 'ka', rowsAfter: 3 },
    // No generated beat has a snare next to all the others, so only an edited one has eight rows.
    { name: '4/4', rhythm: /4\/4/, seed: MANY_ROWS, rows: 7, added: 'snare', rowsAfter: 8 },
  ]) {
    test(`fit into 1440 x 900: ${name}, as made, edited, and with other sound settings`, async ({ page }) => {
      const made = await openEditor(page, rhythm, seed)
      await button(page, 'Close').click()
      await expectReady(page)
      await expectAllRows(page, rows)

      await button(page, 'Edit').click()
      await cell(page, added, 120).click()
      const edited = await save(page, made)
      await expect(button(page, 'Open the original')).toBeVisible()
      await expectAllRows(page, rowsAfter)

      await button(page, 'Edit').click()
      await page.getByLabel('Darbuka tuning').fill('-2')
      await page.locator('[data-sound="tek"]').getByLabel('Volume').fill('-6.5')
      await save(page, edited)
      await expect(page.getByText(/^The MIDI file has the notes only/)).toBeVisible()
      await expectAllRows(page, rowsAfter)
    })
  }
})

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [390, 844],
]) {
  test(`no text lies on another one at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const made = await openEditor(page, /4\/4/, MANY_ROWS)
    await page.getByLabel('Darbuka tuning').fill('-5.5')
    for (const view of ['edit view', 'edited beat']) {
      for (const language of LANGUAGES) {
        await button(page, language).click()
        expect(await overlappingTexts(page), `${view}, ${language}`).toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      }
      if (view === 'edit view') await save(page, made)
    }
  })
}

for (const [width, height] of [
  [1366, 650],
  [390, 844],
]) {
  test(`play stays in reach beside the grid at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('./')
    await makeAndOpen(page, { rhythm: /4\/4/, seed: MANY_ROWS })
    await expectReady(page)
    await page.locator('[data-row="kick"]').last().scrollIntoViewIfNeeded()
    const play = page.getByRole('button', { name: 'Play', exact: true })
    await expect(play).toBeInViewport({ ratio: 1 })
    // Nothing lies on top of it.
    await play.click()
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeInViewport({ ratio: 1 })
    expect((await measureGrid(page)).space).toBeGreaterThanOrEqual(4)
  })
}

test('a stroke on the first step does not touch its name on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('./')
  await makeAndOpen(page, { rhythm: /9\/8/, seed: 7 })
  await expectReady(page)
  for (const language of LANGUAGES) {
    await button(page, language).click()
    expect((await measureGrid(page)).space).toBeGreaterThanOrEqual(4)
  }
})

test('says that another rhythm in the settings is for the next beat', async ({ page }) => {
  await page.goto('./')
  await makeAndOpen(page, { rhythm: /9\/8/, seed: 7 })
  await expectReady(page)
  const note = page.getByText('The open beat is still Roman 9/8.')
  await expect(note).toHaveCount(0)
  await page.getByRole('radio', { name: /4\/4/ }).check({ force: true })
  await expect(note).toBeVisible()
  await expect(page.getByRole('main').getByRole('heading', { name: 'Roman 9/8' })).toBeVisible()
  await makeAndOpen(page, { rhythm: /4\/4/, seed: 7 })
  await expect(note).toHaveCount(0)
})
