import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

/** Seeds with a special meaning in e2e/faulty_worker.py. */
export const SLOW_SEED = 1001
export const BROKEN_SEED = 1003

export async function make(page: Page, options: { rhythm: RegExp; seed?: number }): Promise<void> {
  await page.getByRole('radio', { name: options.rhythm }).check({ force: true })
  if (options.seed !== undefined) {
    await page.getByLabel('Lock the seed').check()
    await page.getByRole('textbox', { name: 'Seed' }).fill(String(options.seed))
  }
  await page.getByRole('button', { name: 'Make beat' }).click()
}

/** Makes a beat and waits until it is open. Before that, the page still shows the beat of before. */
export async function makeAndOpen(page: Page, options: Parameters<typeof make>[1]): Promise<void> {
  const before = page.url()
  await make(page, options)
  await expect(page).not.toHaveURL(before)
}

export async function expectReady(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled()
  await expect(page.locator('[data-tick]').first()).toBeAttached()
}

export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze()
  const serious = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')
  expect(serious.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(' ')}`)).toEqual([])
}
