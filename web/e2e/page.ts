import { readFileSync } from 'node:fs'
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

/** Chooses learned drums for the next beats. The rhythm must be one with a drum kit. */
export async function chooseLearnedDrums(page: Page, style: string): Promise<void> {
  await page.getByRole('radio', { name: /4\/4/ }).check({ force: true })
  await page.getByRole('radio', { name: 'Learned (experimental)' }).check({ force: true })
  await page.getByRole('radio', { name: style, exact: true }).check({ force: true })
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

/** Clicks or taps a download link and gives back the file. */
export async function download(page: Page, link: string, by: 'click' | 'tap' = 'click') {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: link })[by]()])
  return { name: file.suggestedFilename(), data: readFileSync(await file.path()) }
}

export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze()
  const serious = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')
  expect(serious.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(' ')}`)).toEqual([])
}

/** Pairs of texts that cover each other. A bar that stays on the screen may cover the page below it. */
export async function overlappingTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const isSticky = (element: Element) => {
      const { position, zIndex } = getComputedStyle(element)
      return position === 'sticky' && zIndex !== 'auto'
    }
    const texts: { text: string; box: DOMRect; layer: Element | null }[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement!
      const isSeen = parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      if (!node.textContent?.trim() || !isSeen || parent.closest('.visually-hidden')) continue
      let layer: Element | null = parent
      while (layer && !isSticky(layer)) layer = layer.parentElement
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const box of range.getClientRects()) texts.push({ text: node.textContent.trim(), box, layer })
    }
    return texts.flatMap((one, index) =>
      texts
        .slice(index + 1)
        .filter(({ box, layer }) => {
          const width = Math.min(one.box.right, box.right) - Math.max(one.box.left, box.left)
          const height = Math.min(one.box.bottom, box.bottom) - Math.max(one.box.top, box.top)
          // The boxes of two lines may touch, because they are higher than the letters.
          return layer === one.layer && width > 0.5 && height > 3
        })
        .map(({ text }) => `${one.text} / ${text}`),
    )
  })
}
