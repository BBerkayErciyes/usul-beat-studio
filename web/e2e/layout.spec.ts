import { expect, test, type Page } from '@playwright/test'
import { expectReady, makeAndOpen } from './page.ts'

/** This seed uses every drum that a generated 4/4 beat can have at once. */
const MANY_ROWS = 393

/** Lowest and highest edge of all rows, and the smallest space between a label and the grid. */
async function measureGrid(page: Page) {
  return page.evaluate(() => {
    const boxes = [...document.querySelectorAll('[data-row]')].map((row) => row.getBoundingClientRect())
    const spaces = [...document.querySelectorAll('[data-label]')].map((label) => {
      const text = document.createRange()
      text.selectNodeContents(label)
      return boxes[0].left - text.getBoundingClientRect().right
    })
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

  for (const [rhythm, seed, rows] of [
    [/9\/8/, 7, 3],
    [/4\/4/, MANY_ROWS, 7],
  ] as const) {
    test(`fit into 1440 x 900 with ${rows} rows`, async ({ page }) => {
      await page.goto('/')
      await makeAndOpen(page, { rhythm, seed })
      await expectReady(page)
      for (const language of ['Türkçe', 'English']) {
        await page.getByRole('button', { name: language }).click()
        const grid = await measureGrid(page)
        // Two lines of four bars.
        expect(grid.rows).toBe(8 * rows)
        expect(grid.top).toBeGreaterThanOrEqual(0)
        expect(grid.bottom).toBeLessThanOrEqual(900)
        expect(grid.space).toBeGreaterThanOrEqual(8)
      }
    })
  }
})

for (const [width, height] of [
  [1366, 650],
  [390, 844],
]) {
  test(`play stays in reach beside the grid at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await makeAndOpen(page, { rhythm: /4\/4/, seed: MANY_ROWS })
    await expectReady(page)
    await page.locator('[data-row="kick"]').last().scrollIntoViewIfNeeded()
    const play = page.getByRole('button', { name: 'Play', exact: true })
    await expect(play).toBeInViewport({ ratio: 1 })
    // Nothing lies on top of it.
    await play.click()
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeInViewport({ ratio: 1 })
    expect((await measureGrid(page)).space).toBeGreaterThanOrEqual(8)
  })
}

test('says that another rhythm in the settings is for the next beat', async ({ page }) => {
  await page.goto('/')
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
