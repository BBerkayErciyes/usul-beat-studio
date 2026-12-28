import { expect, test, type Page } from '@playwright/test'
import { beatOf, button, openEditor, save } from './editor.ts'
import { expectAccessible, expectReady, makeAndOpen } from './page.ts'
import { differenceTo, numberOfPreviews, recordPreviews, settledPreview } from './preview.ts'

const ROUNDING = 1e-5
const KITS = ['Dry darbuka', 'Deep darbuka', 'Electronic']

const kit = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const choose = (page: Page, name: string) => kit(page, name).check({ force: true })

/** Clicks a kit in the edit view and waits for the loop with its sounds. */
async function change(page: Page, name: string): Promise<void> {
  const before = await numberOfPreviews(page)
  await choose(page, name)
  await expect.poll(() => numberOfPreviews(page)).toBeGreaterThan(before)
  await settledPreview(page)
}

test.beforeEach(({ page }) => recordPreviews(page))

test('the deep darbuka is chosen until another one is', async ({ page }) => {
  await page.goto('./')
  await expect(kit(page, 'Deep darbuka')).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Earlier sound' })).toHaveCount(0)
  await button(page, 'Türkçe').click()
  for (const name of ['Kuru darbuka', 'Derin darbuka', 'Elektronik']) await expect(kit(page, name)).toBeVisible()
})

for (const name of KITS) {
  test(`make, hear, edit and download: ${name}`, async ({ page }) => {
    for (const [rhythm, seed] of [[/9\/8/, 11], [/4\/4/, 393]] as const) {
      await page.goto('./')
      await choose(page, name)
      await makeAndOpen(page, { rhythm, seed })
      await expectReady(page)
      await expect(page.getByRole('main').getByText(name, { exact: true })).toBeVisible()
      for (const link of ['Download MIDI', 'Download WAV']) {
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          page.getByRole('link', { name: link }).click(),
        ])
        expect(await download.failure()).toBeNull()
      }
      await button(page, 'Edit').click()
      await settledPreview(page)
      await expect(kit(page, name)).toBeChecked()
      const { frames, largest } = await differenceTo(page, beatOf(page))
      expect(frames[0]).toBe(frames[1])
      expect(largest).toBeLessThan(ROUNDING)
    }
  })
}

test('another kit is heard at once, can be undone, and is saved with the right preset', async ({ page }) => {
  const parent = await openEditor(page, /4\/4/, 393)
  await expect(button(page, 'Save as new beat')).toBeDisabled()
  await button(page, 'Play').click()
  await expect(page.locator('[data-playhead][data-on]').first()).toBeAttached()

  // While it plays, without a stop.
  await change(page, 'Electronic')
  await expect(button(page, 'Stop')).toBeVisible()
  expect((await differenceTo(page, parent)).largest).toBeGreaterThan(0.05)
  await button(page, 'Undo').click()
  await expect(kit(page, 'Deep darbuka')).toBeChecked()
  await settledPreview(page)
  expect((await differenceTo(page, parent)).largest).toBeLessThan(ROUNDING)

  // The electronic kit has no preset.
  await button(page, 'Redo').click()
  await expectAccessible(page)
  await settledPreview(page)
  const electronic = await save(page, parent)
  expect((await differenceTo(page, electronic)).largest).toBeLessThan(ROUNDING)

  // From there to a recorded kit it comes back, and the controls are added to it.
  await button(page, 'Edit').click()
  await expect(kit(page, 'Electronic')).toBeChecked()
  await change(page, 'Dry darbuka')
  await page.locator('[data-sound="tek"]').getByLabel('Volume').fill('3')
  await page.getByLabel('Darbuka tuning').fill('1')
  await settledPreview(page)
  const dry = await save(page, electronic)
  expect((await differenceTo(page, dry)).largest).toBeLessThan(ROUNDING)
})

test('a beat from before the choice keeps its sound and can change it', async ({ page }) => {
  await page.route('**/artifacts/metadata', async (route) => {
    const response = await route.fetch()
    const file = await response.json()
    delete file.preset
    const { kits } = await (await page.request.get('/api/v1/kits')).json()
    const { sha256 } = kits.find(({ id }: { id: string }) => id === 'synth-basic')
    await route.fulfill({ response, json: { ...file, format_version: 2, kit: { name: 'synth-basic', sha256 } } })
  })
  await openEditor(page, /9\/8/, 7)
  await expect(kit(page, 'Earlier sound')).toBeChecked()
  await expect(button(page, 'Save as new beat')).toBeDisabled()
  await change(page, 'Deep darbuka')
  await expect(button(page, 'Save as new beat')).toBeEnabled()
  await change(page, 'Earlier sound')
  await expect(button(page, 'Save as new beat')).toBeDisabled()
})
