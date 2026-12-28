import { expect, test, type Page } from '@playwright/test'
import { beatOf, button, cell, marks, openEditor, save } from './editor.ts'
import { expectAccessible, expectReady } from './page.ts'
import { differenceTo, lastPreviewPeak, recordPreviews, settledPreview } from './preview.ts'

const ROUNDING = 1e-5

const sound = (page: Page, stroke: string) => page.locator(`[data-sound="${stroke}"]`)

test.beforeEach(({ page }) => recordPreviews(page))

test('volume, tuning and mute sound the same in the preview and in the WAV file', async ({ page }) => {
  const parent = await openEditor(page, /4\/4/, 393)
  await page.getByLabel('Darbuka tuning').fill('-2')
  await sound(page, 'dum').getByLabel('Tuning').fill('-1.5')
  await sound(page, 'tek').getByLabel('Tuning').fill('5.5')
  await sound(page, 'kick').getByLabel('Volume').fill('-6.5')
  await sound(page, 'kick').getByLabel('Tuning').fill('3')
  await sound(page, 'clap').getByRole('button', { name: 'Mute' }).click()
  await expect(sound(page, 'dum').getByText('−1.5 semitones')).toBeVisible()
  await expectAccessible(page)
  await settledPreview(page)
  const saved = await save(page, parent)
  const { frames, largest } = await differenceTo(page, saved)
  expect(frames[0]).toBe(frames[1])
  expect(largest).toBeLessThan(ROUNDING)
  await expect(page.getByText(/^The MIDI file has the notes only/)).toBeVisible()

  // The controls are part of the saved beat, and a further edit starts with them.
  await button(page, 'Edit').click()
  await expect(page.getByLabel('Darbuka tuning')).toHaveValue('-2')
  await expect(sound(page, 'kick').getByLabel('Volume')).toHaveValue('-6.5')
  await expect(sound(page, 'clap').getByRole('button', { name: 'Mute' })).toHaveAttribute('aria-pressed', 'true')
  await settledPreview(page)
  expect((await differenceTo(page, saved)).largest).toBeLessThan(ROUNDING)
})

test('solo is only for listening', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  await sound(page, 'ka').getByRole('button', { name: 'Solo' }).click()
  await settledPreview(page)
  // The level stays the one of the mix, so ka alone is quieter than the whole beat.
  const alone = await lastPreviewPeak(page)
  expect(alone).toBeGreaterThan(0)
  expect(alone).toBeLessThan(0.8)
  await expect(button(page, 'Undo')).toBeDisabled()
  await expect(button(page, 'Save as new beat')).toBeDisabled()
})

test('moving a slider is one step of undo', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  const tuning = page.getByLabel('Darbuka tuning')
  await tuning.focus()
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight')
  await expect(tuning).toHaveValue('3')
  await button(page, 'Undo').click()
  await expect(tuning).toHaveValue('0')
  await expect(button(page, 'Undo')).toBeDisabled()
})

test('says that a silent beat cannot be saved', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  for (const stroke of ['dum', 'tek', 'ka']) {
    await sound(page, stroke).getByRole('button', { name: 'Mute' }).click()
  }
  await expect(page.getByText(/^Nothing can be heard/)).toBeVisible()
  await expect(button(page, 'Save as new beat')).toBeDisabled()
})

test('the whole way: edit, undo, step mode, record, tune, save, download, open from the list', async ({ page }) => {
  const parent = await openEditor(page, /9\/8/, 7)
  const before = await marks(page).count()
  await cell(page, 'ka', 120).click()
  await button(page, 'Undo').click()
  await expect(marks(page)).toHaveCount(before)

  // Step mode starts at the cell of the last click.
  await page.keyboard.press('t')
  await expect(cell(page, 'ka', 120)).toBeFocused()
  await page.keyboard.press('k')
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('t')

  // Whatever the machine is doing, a hit lands on some step. Exact places are tested in playing.spec.ts.
  await page.keyboard.press('r')
  await expect(page.locator('[data-count]')).toHaveText('')
  await expect(page.locator('[data-playhead="2"][data-on]')).toBeAttached()
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('k')
    await page.waitForTimeout(150)
  }
  await page.keyboard.press('r')
  await expect(marks(page)).not.toHaveCount(before + 1)
  const edited = await marks(page).count()
  expect(edited).toBeGreaterThan(before + 1)
  await page.keyboard.press('Space')

  await page.getByLabel('Darbuka tuning').fill('1.5')
  await settledPreview(page)
  const saved = await save(page, parent)
  expect((await differenceTo(page, saved)).largest).toBeLessThan(ROUNDING)
  for (const link of ['Download MIDI', 'Download WAV']) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: link }).click(),
    ])
    expect(download.suggestedFilename()).toContain('-edit-')
  }
  await page.goto('./')
  await button(page, /^Open 9\/8 .* Edited, /).first().click()
  await expectReady(page)
  expect(beatOf(page)).toBe(saved)
  await button(page, 'Edit').click()
  await expect(marks(page)).toHaveCount(edited)
  await expect(page.getByLabel('Darbuka tuning')).toHaveValue('1.5')
  await expectAccessible(page)
})

test('a row that is not heard is marked in the grid', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  await sound(page, 'ka').getByRole('button', { name: 'Solo' }).click()
  await expect(page.locator('[data-row="dum"][data-quiet]')).toHaveCount(8)
  await expect(page.locator('[data-row="ka"][data-quiet]')).toHaveCount(0)
})
