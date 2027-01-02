import type { Page } from '@playwright/test'

/** The row of a setting. Its name has the value too, and the button beside it only takes the value back. */
export const row = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Settings' }).getByRole('button', { name: new RegExp(`^${name}: (?!back to auto)`) })

export async function choose(page: Page, name: string, option: string) {
  await row(page, name).click()
  await page.getByRole('dialog', { name }).getByRole('button', { name: new RegExp(`^${option}( |$)`) }).click()
}

export async function type(page: Page, name: 'Tempo' | 'Seed', text: string) {
  await row(page, name).click()
  const field = page.getByRole('dialog', { name }).getByRole('textbox', { name })
  await field.fill(text)
  await field.press('Enter')
}
