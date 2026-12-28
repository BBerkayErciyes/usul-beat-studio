// Records docs/screenshots/studio.gif from the static demo. Needs npm run build:demo and uv.
//   node scripts/record-gif.mjs
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'

const web = resolve(import.meta.dirname, '..')
const target = resolve(web, '../docs/screenshots/studio.gif')
const frames = mkdtempSync(join(tmpdir(), 'usul-gif-'))
const PORT = '15179'
const FRAME_MS = 125

const server = spawn(process.execPath, ['scripts/serve-demo.mjs', '--port', PORT], { cwd: web })
await new Promise((ready) => server.stdout.once('data', ready))
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const button = (name) => page.getByRole('button', { name, exact: true })
  let count = 0
  const times = []
  const shoot = async (hold = 0) => {
    const name = `${String(count++).padStart(3, '0')}.png`
    writeFileSync(join(frames, name), await page.screenshot())
    times.push({ name, at: performance.now(), hold })
  }
  const film = async (seconds) => {
    for (const end = performance.now() + seconds * 1000; performance.now() < end; ) {
      const next = performance.now() + FRAME_MS
      await shoot()
      await page.waitForTimeout(Math.max(0, next - performance.now()))
    }
  }

  await page.goto(`http://127.0.0.1:${PORT}/`)
  await page.getByText('The generator is ready').waitFor()
  await page.getByLabel('Lock the seed').check()
  await page.getByRole('textbox', { name: 'Seed' }).fill('7')
  await page.evaluate(() => scrollTo(0, 0))
  await shoot(1200)
  await button('Make beat').click()
  await button('Play').and(page.locator(':enabled')).waitFor()
  await shoot(700)
  await button('Play').click()
  await film(4.5)
  await button('Stop').click()
  await button('Edit').click()
  await page.locator('[data-cell][aria-pressed="true"]').first().waitFor()
  await shoot(700)
  for (const [stroke, tick] of [['ka', 120], ['ka', 360], ['tek', 240]]) {
    await page.locator(`[data-cell="${stroke}"][data-grid-tick="${tick}"]`).click()
    await shoot(450)
  }
  await page.waitForTimeout(800)
  await button('Play').click()
  await film(3)

  const steps = times.map(({ name, at, hold }, i) => ({
    name,
    ms: hold || Math.min(400, Math.round((times[i + 1]?.at ?? at + FRAME_MS) - at)),
  }))
  writeFileSync(join(frames, 'steps.json'), JSON.stringify(steps))
} finally {
  await browser.close()
  server.kill()
}

// One palette for all frames, so that a picture changes only where something moves.
const program = `
import json, sys
from pathlib import Path
from PIL import Image
folder, target = Path(sys.argv[1]), sys.argv[2]
steps = json.loads((folder / "steps.json").read_text())
images = [Image.open(folder / s["name"]).convert("RGB").resize((960, 600), Image.LANCZOS) for s in steps]
sample = Image.new("RGB", (960, 1200))
sample.paste(images[len(images) // 3], (0, 0)); sample.paste(images[-1], (0, 600))
sample.paste((0x96, 0x18, 0x2b), (0, 0, 200, 200))  # The colour of a dum covers few pixels and would be lost.
palette = sample.quantize(48, dither=Image.Dither.NONE)
flat = [i.quantize(palette=palette, dither=Image.Dither.NONE) for i in images]
flat[0].save(target, save_all=True, append_images=flat[1:], duration=[s["ms"] for s in steps], loop=0, optimize=True, disposal=1)
print(len(flat), "frames,", Path(target).stat().st_size // 1024, "kB")
`
execFileSync(process.env.UV ?? 'uv', ['run', '--no-project', '--with', 'pillow==12.1.0', 'python', '-c', program, frames, target], {
  stdio: 'inherit',
})
