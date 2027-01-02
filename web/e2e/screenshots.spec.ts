import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { choose, row, type } from './form.ts'

/** The pictures of the README. `python e2e/run.py screenshots` writes them. Needs uv. */
const TARGET = resolve('../docs/screenshots')
const FRAMES = resolve('test-results/frames')
const FRAME_MS = 125

const python = (script: string, ...values: string[]) =>
  execFileSync(
    process.env.UV ?? 'uv',
    ['run', '--no-project', '--with', 'pillow==12.1.0', 'python', join('scripts', script), ...values],
    { stdio: 'inherit' },
  )

test('a song is made, played and jumped through', async ({ page, browser }) => {
  test.setTimeout(600_000)
  rmSync(FRAMES, { recursive: true, force: true })
  mkdirSync(FRAMES, { recursive: true })
  const taken: { name: string; at: number; hold: number }[] = []
  const shoot = async (hold = 0) => {
    const name = `${String(taken.length).padStart(3, '0')}.png`
    await page.screenshot({ path: join(FRAMES, name) })
    taken.push({ name, at: performance.now(), hold })
  }
  const film = async (seconds: number) => {
    for (const end = performance.now() + seconds * 1000; performance.now() < end; ) {
      const next = performance.now() + FRAME_MS
      await shoot()
      await page.waitForTimeout(Math.max(0, next - performance.now()))
    }
  }

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await choose(page, 'Length', '2 min')
  await row(page, 'Rhythm').click()
  await shoot(1200)
  await page.keyboard.press('Escape')
  await choose(page, 'Rhythm', 'Bounce')
  await type(page, 'Seed', '1')
  await shoot(900)
  await page.getByRole('button', { name: 'Make song' }).click()
  await film(1.5)
  await expect(page.getByText('The loop is ready. The full song is being rendered')).toBeVisible({ timeout: 180_000 })
  await shoot(1200)
  await expect(page.getByRole('link', { name: 'Song WAV' })).toBeVisible({ timeout: 360_000 })
  await page.getByRole('group', { name: 'What to play' }).getByText('Full song').click()
  const parts = page.getByRole('group', { name: 'Parts of the song' }).getByRole('button')
  await expect(parts.first()).toBeEnabled()
  await shoot(1200)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await film(2)
  for (const part of [1, 3, 5]) {
    await parts.nth(part).click()
    await film(2)
  }
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  const steps = taken.map(({ name, at, hold }, i) => ({
    name,
    ms: hold || Math.min(400, Math.round((taken[i + 1]?.at ?? at + FRAME_MS) - at)),
  }))
  writeFileSync(join(FRAMES, 'steps.json'), JSON.stringify(steps))
  python('make-gif.py', FRAMES, join(TARGET, 'studio.gif'))

  const finished = async (each: Page) => {
    await each.goto(page.url())
    await expect(each.getByRole('group', { name: 'Parts of the song' }).getByRole('button').first()).toBeEnabled({ timeout: 60_000 })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await finished(page)
  await page.screenshot({ path: join(TARGET, 'studio.png') })

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await finished(phone)
  await phone.screenshot({ path: join(TARGET, 'phone.png') })
  await phone.close()

  await page.getByRole('tab', { name: 'Lyrics and vocals' }).click()
  await page.getByRole('textbox', { name: /^Hook at/ }).fill('Gece uzun sokak dar\nCebimde eski bir yol var')
  await page.screenshot({ path: join(TARGET, 'lyrics.png') })
  await page.getByRole('tab', { name: 'Editor' }).click()
  await expect(page.getByText(/^Preview of Hook/)).toBeVisible({ timeout: 120_000 })
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 120_000 })
  await page.screenshot({ path: join(TARGET, 'editor.png') })
})

test('the rhythms of a style', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await row(page, 'Rhythm').click()
  await expect(page.getByRole('dialog', { name: 'Rhythm' })).toBeVisible()
  await page.screenshot({ path: join(TARGET, 'rhythm.png') })
})
