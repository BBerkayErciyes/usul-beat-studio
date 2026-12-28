import { expect, type Page } from '@playwright/test'
import { expectReady, makeAndOpen } from './page.ts'
import { settledPreview } from './preview.ts'

export const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
export const cell = (page: Page, stroke: string, tick: number) =>
  page.locator(`[data-cell="${stroke}"][data-grid-tick="${tick}"]`)
export const marks = (page: Page) => page.locator('[data-cell][aria-pressed="true"]')
export const beatOf = (page: Page) => new URL(page.url()).searchParams.get('beat')!

export async function openEditor(page: Page, rhythm: RegExp, seed: number): Promise<string> {
  await page.goto('./')
  await makeAndOpen(page, { rhythm, seed })
  await expectReady(page)
  await button(page, 'Edit').click()
  await expect(page.getByRole('heading', { name: /^Edit / })).toBeVisible()
  await settledPreview(page)
  return beatOf(page)
}

export async function save(page: Page, parent: string): Promise<string> {
  await button(page, 'Save as new beat').click()
  await expect(page).not.toHaveURL(new RegExp(parent))
  await expectReady(page)
  return beatOf(page)
}
