import { expect, test, type Page } from '@playwright/test'
import { button, cell, marks, openEditor } from './editor.ts'
import { expectAccessible } from './page.ts'
import { recordPreviews, settledPreview } from './preview.ts'

type Sounds = Window & { strikes: { when: number; loop: boolean; channels: number }[] }

test.beforeEach(async ({ page }) => {
  await recordPreviews(page)
  // Notes every sound that starts in the page, but not the ones of a preview.
  await page.addInitScript(() => {
    const strikes: Sounds['strikes'] = []
    ;(window as unknown as Sounds).strikes = strikes
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, when = 0, ...rest) {
      if (!(this.context instanceof OfflineAudioContext)) {
        strikes.push({ when, loop: this.loop, channels: this.buffer?.numberOfChannels ?? 0 })
      }
      return start.call(this, when, ...rest)
    }
  })
})

/** Sounds of keys: stereo, not a loop, at once. */
const strikes = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as Sounds).strikes.filter((each) => !each.loop && each.channels === 2 && each.when === 0)
        .length,
  )

/** Presses a key in the moment when the playhead reaches a tick. */
function pressAt(page: Page, code: string, bar: number, tick: number, ticksPerBar: number, shiftKey = false) {
  return page.evaluate(
    ([code, bar, share, shiftKey]) =>
      new Promise<void>((resolve) => {
        // After all callbacks of a frame, so the playhead is up to date. A frame that took long is not used, because
        // the sound has gone on since then. A passed place waits for the next round.
        const look = () => requestAnimationFrame((begin) => setTimeout(() => press(begin)))
        const press = (begin: number) => {
          const line = document.querySelector<HTMLElement>(`[data-playhead="${bar}"][data-on]`)
          const at = line ? parseFloat(line.style.left) / 100 : -1
          if (at < share || at > share + 0.02 || performance.now() - begin > 10) return look()
          document.body.dispatchEvent(new KeyboardEvent('keydown', { code, shiftKey, bubbles: true, cancelable: true }))
          resolve()
        }
        look()
      }),
    [code, bar, (tick + 60) / ticksPerBar, shiftKey] as const,
  )
}

const recording = (page: Page) => page.getByRole('status').filter({ hasText: /^Recording$/ })

test('keys play at once, and change nothing outside of step mode', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  const before = await marks(page).count()
  await page.keyboard.press('f')
  await page.keyboard.press('Shift+J')
  expect(await strikes(page)).toBe(2)
  // A held key does not repeat, and 9/8 has no trap drums.
  await page.keyboard.down('k')
  await page.keyboard.down('k')
  await page.keyboard.up('k')
  await page.keyboard.press('a')
  expect(await strikes(page)).toBe(3)
  await expect(marks(page)).toHaveCount(before)
  // Never while typing.
  await page.getByLabel('Delay of my hits, in ms').focus()
  await page.keyboard.press('f')
  expect(await strikes(page)).toBe(3)
})

test('step mode: arrows move the cursor, keys add and remove', async ({ page }) => {
  await openEditor(page, /4\/4/, 393)
  await page.keyboard.press('t')
  await expect(page.getByLabel('Step mode (T)')).toBeChecked()
  await expect(cell(page, 'dum', 0)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('[data-cursor]')).toBeAttached()
  await page.keyboard.press('g')
  await expect(cell(page, 'open_hat', 120)).toHaveAttribute('aria-label', /normal$/)
  await page.keyboard.press('Shift+K')
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-label', /strong$/)
  await expect(cell(page, 'ka', 120)).toBeFocused()
  await page.keyboard.press('k')
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-pressed', 'false')
  expect(await strikes(page)).toBe(3)
  // The arrows also work after a click somewhere else.
  await button(page, 'Undo').click()
  await page.keyboard.press('ArrowRight')
  await expect(cell(page, 'ka', 240)).toBeFocused()
  // Up from the first row goes to the last line. The bar at the top must not cover the way back.
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowUp')
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp')
  // The page scrolls smoothly, so the cell needs a moment to arrive.
  await expect
    .poll(async () => (await page.locator('[data-cell]:focus').boundingBox())!.y)
    .toBeGreaterThan(70)
  await expectAccessible(page)
})

test('records hits into the loop, as one step of undo', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  const before = await marks(page).count()
  for (const tick of [120, 360]) await expect(cell(page, 'ka', tick)).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('r')
  await expect(recording(page)).toBeVisible()
  await expect(page.locator('[data-count]')).toHaveText(/^[1-9]$/)
  await expect(button(page, 'Undo')).toBeDisabled()
  await pressAt(page, 'KeyK', 0, 120, 2160)
  await pressAt(page, 'KeyK', 0, 360, 2160, true)
  await expect(cell(page, 'ka', 120)).toHaveAttribute('aria-label', /normal$/)
  await expect(cell(page, 'ka', 360)).toHaveAttribute('aria-label', /strong$/)
  // A stroke that is there stays as it is.
  await pressAt(page, 'KeyF', 1, 0, 2160)
  await page.keyboard.press('Escape')
  await expect(recording(page)).toHaveCount(0)
  await expect(button(page, 'Stop')).toBeVisible()
  await expect(marks(page)).toHaveCount(before + 2)
  await button(page, 'Undo').click()
  await expect(marks(page)).toHaveCount(before)
  await expect(button(page, 'Undo')).toBeDisabled()
  await button(page, 'Redo').click()
  await expect(marks(page)).toHaveCount(before + 2)
})

test('without quantize the timing is kept, and the end of the loop belongs to step 1', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  await page.getByLabel('Snap recorded hits to the grid').uncheck()
  await page.getByLabel('Click while recording').uncheck()
  await button(page, 'Start at bar 8').click()
  await cell(page, 'ka', 0).click()
  if ((await cell(page, 'ka', 0).getAttribute('aria-pressed')) === 'true') await cell(page, 'ka', 0).click()
  await button(page, 'Record').click()
  await pressAt(page, 'KeyK', 7, 2160 - 50, 2160)
  const mark = cell(page, 'ka', 0).locator('[data-tick]')
  await expect(mark).toHaveAttribute('data-bar', '7')
  const tick = Number(await mark.getAttribute('data-tick'))
  // One frame and the output of the test browser are the tolerance.
  expect(tick).toBeGreaterThan(2160 - 58)
  expect(tick).toBeLessThan(2160)
  await page.keyboard.press('Space')
  await expect(button(page, 'Play')).toBeVisible()
  await expect(button(page, 'Record')).toBeVisible()
})

test('keys can be changed, conflicts are refused, and the choice is remembered', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  const dum = page.locator('[data-key-of="dum"]')
  await expect(dum).toHaveText('F')
  await dum.click()
  await page.keyboard.press('j')
  await expect(page.getByText('This key already plays: Tek.')).toBeVisible()
  await page.keyboard.press('r')
  await expect(page.getByText(/^This key has another meaning/)).toBeVisible()
  await expectAccessible(page)
  await page.keyboard.press('b')
  await expect(dum).toHaveText('B')
  expect(await strikes(page)).toBe(0)
  await page.keyboard.press('b')
  expect(await strikes(page)).toBe(1)
  await page.reload()
  await expect(dum).toHaveText('B')
  await button(page, 'Reset keys').click()
  await expect(dum).toHaveText('F')
})

test('measures the delay of taps', async ({ page }) => {
  await openEditor(page, /9\/8/, 7)
  await button(page, 'Measure').click()
  const dialog = page.getByRole('dialog', { name: 'Measure the delay' })
  await dialog.getByRole('button', { name: 'Start' }).click()
  await expect(dialog.getByRole('button', { name: /Tap along/ })).toBeFocused()
  // Taps 100 ms after each click. The first click comes one interval after the start.
  await page.evaluate(async () => {
    const pad = document.activeElement!
    const begin = performance.now()
    for (let click = 1; click <= 12; click++) {
      await new Promise((resolve) => setTimeout(resolve, begin + click * 600 + 100 - performance.now()))
      pad.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', key: 'j', bubbles: true, cancelable: true }))
    }
  })
  const use = dialog.getByRole('button', { name: /^Use \d+ ms$/ })
  await expect(use).toBeVisible()
  const delay = parseInt((await use.textContent())!.replace(/\D+/, ''))
  // The buffers of the test browser and the time to the first tap are in it.
  expect(delay).toBeGreaterThan(40)
  expect(delay).toBeLessThan(200)
  await expectAccessible(page)
  await use.click()
  const field = page.getByLabel('Delay of my hits, in ms')
  await expect(field).toHaveValue(String(delay))
  await field.fill('-500')
  await field.press('Enter')
  await expect(field).toHaveValue('-100')
})

test('shows all shortcuts in a small panel', async ({ page }) => {
  await openEditor(page, /4\/4/, 393)
  await button(page, 'Shortcuts').click()
  const dialog = page.getByRole('dialog', { name: 'Shortcuts' })
  await expect(dialog.getByText('Open hat')).toBeVisible()
  await expectAccessible(page)
  // Keys belong to the dialog now.
  await page.keyboard.press('f')
  expect(await strikes(page)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await settledPreview(page)
})
