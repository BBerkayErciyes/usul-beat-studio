import { expect, test } from '@playwright/test'
import { BROKEN_SEED, expectReady, makeAndOpen, SLOW_SEED } from './page.ts'

test.describe.configure({ mode: 'parallel' })

const FOLDER = process.env.SCREENSHOTS ?? '../docs/screenshots'

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [390, 844],
]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height } })

    test('all states', async ({ page }) => {
      const shoot = (name: string) =>
        page.screenshot({ path: `${FOLDER}/${name}-${width}.png`, fullPage: width < 700 })

      await page.goto('./')
      await expect(page.getByRole('button', { name: 'Make beat' })).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      await shoot('empty')

      await makeAndOpen(page, { rhythm: /9\/8/, seed: SLOW_SEED })
      await expect(page.getByRole('main').getByText('Rendering the sound')).toBeVisible()
      await expect(page.locator('[data-lit]').first()).toBeAttached()
      await shoot('generating')

      await expectReady(page)
      await page.getByRole('button', { name: 'Start at bar 3' }).click()
      await page.getByRole('button', { name: 'Play', exact: true }).click()
      await expect(page.locator('[data-playhead="3"][data-on]')).toBeAttached({ timeout: 20_000 })
      await page.waitForTimeout(900)
      await shoot('ready-9-8')
      await page.getByRole('button', { name: 'Stop', exact: true }).click()

      await makeAndOpen(page, { rhythm: /4\/4/, seed: 201 })
      await expectReady(page)
      await page.getByRole('button', { name: 'Start at bar 7' }).click()
      await page.getByRole('button', { name: 'Play', exact: true }).click()
      await expect(page.locator('[data-playhead="7"][data-on]')).toBeAttached()
      await page.waitForTimeout(700)
      await shoot('ready-4-4')

      await page.getByRole('button', { name: 'Edit', exact: true }).click()
      await page.locator('[data-cell="ka"][data-grid-tick="120"]').click()
      await page.locator('[data-sound="clap"]').getByRole('button', { name: 'Mute' }).click()
      await page.evaluate(() => scrollTo(0, 0))
      await page.keyboard.press('t')
      await shoot('edit')
      const made = page.url()
      await page.getByRole('button', { name: 'Save as new beat' }).click()
      await expect(page).not.toHaveURL(made)
      await expectReady(page)
      await page.evaluate(() => scrollTo(0, 0))
      await shoot('edited')

      await makeAndOpen(page, { rhythm: /9\/8/, seed: BROKEN_SEED })
      await expect(page.getByRole('alert')).toBeVisible()
      await shoot('error')
    })
  })
}
