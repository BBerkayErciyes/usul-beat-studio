import { chromium, expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** The pictures of the README. `python e2e/run.py screenshots` writes them. Needs uv, and a screen for the list of rhythms. */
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
  await page.getByRole('group', { name: 'Length' }).getByText('2 min').click()
  await page.getByRole('combobox', { name: 'Rhythm' }).selectOption('Bounce')
  await shoot(900)
  await page.getByText('Tempo, key, seed and layers').click()
  await page.getByRole('textbox', { name: 'Seed' }).fill('1')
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

test('the list of rhythms', async ({ baseURL }) => {
  test.setTimeout(120_000)
  // The list belongs to the system and not to the page, so only a picture of the screen has it. Which way of drawing
  // reaches a virtual screen depends on the computer.
  const problems: unknown[] = []
  for (const drawing of [['--disable-gpu'], ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], []]) {
    try {
      return await takeList(baseURL!, drawing)
    } catch (error) {
      problems.push(error)
    }
  }
  throw new AggregateError(problems, problems.join('\n'))
})

async function takeList(baseURL: string, drawing: string[]) {
  const browser = await chromium.launch({
    headless: false,
    args: ['--window-position=0,0', '--window-size=1440,1000', ...drawing],
  })
  try {
    const page = await browser.newPage({ viewport: null, baseURL })
    await page.goto('/')
    const rhythm = page.getByRole('combobox', { name: 'Rhythm' })
    await expect(rhythm).toBeVisible()
    await page.bringToFront()
    const box = await page.evaluate(() => {
      const [x, y] = [screenX + (outerWidth - innerWidth) / 2, screenY + outerHeight - innerHeight]
      return [x, y, x + innerWidth, y + innerHeight].map((value) => String(Math.round(value)))
    })
    await page.waitForTimeout(2000)
    mkdirSync('test-results', { recursive: true })
    const closed = resolve('test-results/closed.png')
    python('grab-screen.py', closed, ...box)
    // The click can wait for the list to close.
    const click = rhythm.click({ timeout: 10_000 }).catch(() => undefined)
    await page.waitForTimeout(1500)
    python('grab-screen.py', join(TARGET, 'rhythm.png'), ...box, closed)
    await page.keyboard.press('Escape')
    await click
  } finally {
    await browser.close()
  }
}
