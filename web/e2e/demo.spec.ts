import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { choose, row, type } from './form.ts'

const RENDER = 150_000
const loopLink = (page: Page) => page.getByRole('link', { name: 'Loop WAV' })

const openTab = (page: Page, name: string) => page.getByRole('tab', { name }).click()

async function makeLoop(page: Page) {
  await choose(page, 'Length', 'Loop')
  await type(page, 'Seed', '5')
  await page.getByRole('button', { name: 'Make song' }).click()
}

async function wav(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), loopLink(page).click()])
  return readFile(await file.path())
}

test('@core makes a loop in the browser, plays it, and makes it again', async ({ page }) => {
  test.setTimeout(RENDER * 3)
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  await page.goto('./')
  await expect(page.getByText('The generator is ready')).toBeVisible({ timeout: RENDER })

  await makeLoop(page)
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  const first = await wav(page)
  expect(first.subarray(0, 4).toString()).toBe('RIFF')
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

  // Only the settings are kept, and the same ones give the same file, also in a browser that has no processor for a
  // second worker.
  await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 1 }))
  await page.reload()
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  expect((await wav(page)).equals(first)).toBe(true)

  // No backend and nothing from another server.
  const own = new URL(page.url()).origin
  expect(requests.filter((url) => url.includes('/api/'))).toEqual([])
  expect(requests.filter((url) => !url.startsWith(own) && !url.startsWith('blob:'))).toEqual([])
})

/** 24 bit stereo, as numbers from -1 to 1 of the left side. */
function left(file: Buffer) {
  const frames = (file.length - 44) / 6
  return Float32Array.from({ length: frames }, (_, i) => file.readIntLE(44 + i * 6, 3) / 2 ** 23)
}

/** Half a second of a tone, 16 bit mono. */
function tone() {
  const samples = Int16Array.from({ length: 22_050 }, (_, i) => 12_000 * Math.sin(i / 8))
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + samples.byteLength, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(44_100, 24)
  header.writeUInt32LE(88_200, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(samples.byteLength, 40)
  return Buffer.concat([header, Buffer.from(samples.buffer)])
}

test('puts a voice over a beat, keeps it, and records one', async ({ page }) => {
  test.setTimeout(RENDER * 3)
  const sent: string[] = []
  page.on('request', (request) => request.method() !== 'GET' && sent.push(request.url()))
  const mix = async () => {
    const button = page.getByRole('button', { name: 'Download mix with voice' })
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
    expect(file.suggestedFilename()).toMatch(/seed5-loop-vocals\.wav$/)
    return left(await readFile(await file.path()))
  }
  await page.goto('./')
  await makeLoop(page)
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  const beat = left(await wav(page))
  await openTab(page, 'Lyrics and vocals')

  await page.locator('input[type=file]').setInputFiles({ name: 'verse.wav', mimeType: 'audio/wav', buffer: tone() })
  await expect(page.getByText('verse.wav')).toBeVisible()
  await page.getByRole('spinbutton', { name: 'Start (seconds)' }).fill('2')
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  const first = await mix()
  expect(first.length).toBe(beat.length)
  // Both were turned down by the same factor, and only where the voice is there is more than the beat.
  const factor = first.reduce((sum, x, i) => (i < 80_000 ? sum + x * beat[i] : sum), 0) /
    beat.reduce((sum, x, i) => (i < 80_000 ? sum + x * x : sum), 0)
  const difference = (from: number, to: number) => {
    let most = 0
    for (let i = from; i < to; i++) most = Math.max(most, Math.abs(first[i] - factor * beat[i]))
    return most
  }
  expect(difference(0, 88_200)).toBeLessThan(0.001)
  expect(difference(88_200, 110_000)).toBeGreaterThan(0.1)
  expect(difference(110_300, beat.length)).toBeLessThan(0.001)

  await page.reload()
  await expect(page.getByText('verse.wav')).toBeVisible({ timeout: RENDER })
  await page.getByRole('button', { name: 'Remove voice' }).click()
  await page.getByRole('button', { name: 'Yes, delete' }).click()

  await page.getByRole('button', { name: 'Record', exact: true }).click()
  await expect(page.getByText('Recording. It ends')).toBeVisible()
  await page.waitForTimeout(2500)
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await expect(page.getByText('Recording, 0:0')).toBeVisible()
  const start = Number(await page.getByRole('spinbutton', { name: 'Start (seconds)' }).inputValue())
  expect(Math.abs(start)).toBeLessThan(0.6)
  await mix()
  expect(sent).toEqual([])
})

test('counts syllables and rhymes of a text, and keeps it with the song', async ({ page }) => {
  test.setTimeout(RENDER * 2)
  const sent: string[] = []
  page.on('request', (request) => request.method() !== 'GET' && sent.push(request.url()))
  await page.goto('./')
  await makeLoop(page)
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })

  await openTab(page, 'Lyrics and vocals')
  const text = page.getByRole('textbox', { name: 'Hook at 0:00' })
  await text.fill('sokaklar karanlık\nbiz bunu yarattık')
  const bars = page.getByRole('list', { name: 'Bars of Hook at 0:00' }).getByRole('listitem')
  await expect(bars).toHaveCount(8)
  await expect(bars.nth(0)).toContainText('6 syllables')
  await expect(bars.nth(1)).toContainText('strong rhyme of 3 syllables with bar 1')
  // The space key writes, and does not play.
  await text.press('End')
  await text.press('Space')
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible()
  // Each line stands beside what is said about it. In one step, because the page can still be scrolling.
  const off = await text.evaluate((area) => {
    const style = getComputedStyle(area)
    const top = area.getBoundingClientRect().top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop)
    return [...area.nextElementSibling!.children].map(
      (row, index) => row.getBoundingClientRect().top - top - index * parseFloat(style.lineHeight),
    )
  })
  expect(Math.max(...off.map(Math.abs))).toBeLessThan(1)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download text' }).click()])
  expect(file.suggestedFilename()).toMatch(/seed5-loop-lyrics\.txt$/)
  expect(await readFile(await file.path(), 'utf8')).toContain('sokaklar karanlık\nbiz bunu yarattık')

  // Another song would take its place.
  await page.setViewportSize({ width: 1280, height: 720 })
  await openTab(page, 'Generator')
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(page.getByRole('dialog')).toContainText('Your lyrics are not saved')
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.getByRole('button', { name: 'Back to the lyrics' }).click()
  await page.getByRole('button', { name: 'Save song and lyrics' }).click()
  await expect(page.getByText('Saved with the song')).toBeVisible()

  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Hook at 0:00' })).toHaveValue(/yarattık/, { timeout: RENDER })
  await openTab(page, 'Saved (1)')
  const saved = page.getByRole('region', { name: 'Saved songs' })
  await saved.getByRole('button', { name: /^Lyrics/ }).click()
  await expect(saved.getByText('biz bunu yarattık')).toBeVisible()
  await saved.getByRole('button', { name: /^Delete/ }).click()
  await saved.getByRole('group', { name: 'Delete this song and its lyrics for good?' }).getByRole('button', { name: 'Yes, delete' }).click()
  await openTab(page, 'Lyrics and vocals')
  await expect(page.getByRole('textbox', { name: 'Hook at 0:00' })).toHaveValue('')
  expect(sent).toEqual([])
})

test('edits every layer of a loop, and makes a new song of it', async ({ page }) => {
  test.setTimeout(RENDER * 4)
  await page.goto('./')
  await makeLoop(page)
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  const original = await wav(page)
  const address = page.url()

  await page.getByRole('button', { name: 'Edit notes' }).click()
  const editor = page.getByRole('tabpanel', { name: 'Editor' })
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled({ timeout: RENDER })
  await expect(page.getByText('Preview of Hook')).toBeVisible({ timeout: RENDER })
  await play.click()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

  // A hit that was not there, with its undo from the keyboard.
  const make = editor.getByRole('button', { name: 'Make a new song' })
  await expect(make).toBeDisabled()
  const drums = editor.getByRole('group', { name: 'Drums', exact: true })
  const empty = drums.getByRole('button', { name: /^Clap, [12], \d, [\d.]+$/ }).first()
  const place = (await empty.getAttribute('aria-label'))!
  await empty.click()
  await expect(drums.getByRole('button', { name: `${place}, velocity` })).toHaveAttribute('aria-pressed', 'true')
  await expect(make).toBeEnabled()
  await page.keyboard.press('Control+z')
  await expect(make).toBeDisabled()
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Shift+ArrowUp')
  await expect(page.getByText('Preview of Hook')).toBeVisible({ timeout: RENDER })
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()

  // Played while the loop runs, and written down.
  await editor.getByText('Play with the keyboard').click()
  await editor.getByRole('checkbox', { name: 'Write what I play' }).check()
  const claps = drums.getByRole('button', { name: /^Clap, .*velocity/ })
  const written = await claps.count()
  await expect(async () => {
    await page.keyboard.press('d')
    expect(await claps.count()).toBeGreaterThan(written)
  }).toPass({ intervals: [300], timeout: 20_000 })

  // Every pitched layer is in the same roll. Here with the mouse, the keys are in SongEditor.test.tsx.
  const layers = editor.getByRole('group', { name: 'What plays in this part' })
  const roll = editor.getByRole('group', { name: 'Notes', exact: true })
  const notes = roll.locator('[data-note]')
  const drag = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 4 })
    await page.mouse.up()
  }
  const undo = editor.getByRole('button', { name: 'Undo', exact: true })
  for (const layer of [/^808/, /^Melody/, /^(Pad|Chords)/]) {
    await layers.getByRole('button', { name: layer }).first().click()
    await expect(notes.first()).toBeVisible()
    const before = await notes.count()
    const first = notes.first()
    await first.scrollIntoViewIfNeeded()
    const box = (await first.boundingBox())!
    const name = (await first.getAttribute('aria-label'))!
    // Two rows up is another note of the key. One step of undo takes the whole drag back.
    await drag({ x: box.x + 3, y: box.y + 8 }, { x: 0, y: -32 })
    await expect(roll.getByRole('button', { name, pressed: true })).toHaveCount(0)
    await expect(roll.locator('[data-note][aria-pressed=true]')).toHaveCount(1)
    await undo.click()
    await expect(roll.getByRole('button', { name }).last()).toBeVisible()
    await expect(notes).toHaveCount(before)
    await first.click({ button: 'right', position: { x: 3, y: 8 } })
    await expect(notes).toHaveCount(before - 1)
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await editor.getByRole('button', { name: 'This layer as generated' }).click()
    await expect(notes).toHaveCount(before)
  }
  // A second melody in a song that has none: a click sets a note, its end is dragged, and it is heard.
  await layers.getByRole('button', { name: /^Counter melody/ }).click()
  await expect(notes).toHaveCount(0)
  // The roll is as high as all its pitches, and the window around it shows a part of them.
  const view = roll.locator('..')
  await view.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  const sheet = (await view.boundingBox())!
  const middle = { x: sheet.x + sheet.width / 2, y: sheet.y + 120 }
  expect(await view.evaluate((element, { x, y }) => element.contains(document.elementFromPoint(x, y)), middle)).toBe(true)
  await page.mouse.click(middle.x, middle.y)
  await expect(notes).toHaveCount(1)
  const made = (await notes.first().boundingBox())!
  await drag({ x: made.x + made.width - 3, y: made.y + 8 }, { x: made.width, y: 0 })
  await expect.poll(async () => (await notes.first().boundingBox())!.width).toBeGreaterThan(1.5 * made.width)
  await expect(page.getByText('Preview of Hook')).toBeVisible({ timeout: RENDER })
  await editor.getByRole('switch').first().click()
  await expect(editor.getByRole('switch').first()).not.toBeChecked()

  // Another page keeps the change and the engine, and its keys play no drums.
  await openTab(page, 'Generator')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await openTab(page, 'Editor')
  await expect(make).toBeEnabled()
  await expect(play).toBeEnabled()
  for (const [width, height] of [[1366, 620], [1280, 600], [390, 844]]) {
    await page.setViewportSize({ width, height })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if (width > 1000) await expect(make).toBeInViewport({ ratio: 1 })
    await expect(play).toBeInViewport({ ratio: 1 })
  }
  await page.setViewportSize({ width: 1280, height: 720 })

  // Another song would take the place of this one, with its changes.
  await openTab(page, 'Generator')
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(page.getByRole('dialog')).toContainText('Your changes are not a song yet')
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Make song' }).click()
  await page.getByRole('button', { name: 'Back to the editor' }).click()
  expect(page.url()).toContain(new URL(address).search)
  await make.click()
  await expect(page.getByText('seed 5 · Loop · edited')).toBeVisible({ timeout: RENDER })
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  expect(page.url()).not.toBe(address)
  const edited = await wav(page)
  expect(edited.length).toBe(original.length)
  expect(edited.equals(original)).toBe(false)
})

test('saves and rates a song in the browser', async ({ page }) => {
  test.setTimeout(RENDER * 2)
  await page.goto('./')
  await makeLoop(page)
  await page.getByRole('button', { name: 'Save song' }).click({ timeout: RENDER })
  const original = await wav(page)
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  const [ratings] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download all ratings (1)' }).click(),
  ])
  expect(ratings.suggestedFilename()).toBe('ratings.json')
  expect(JSON.parse((await readFile(await ratings.path())).toString())).toMatchObject({
    formatVersion: 1,
    ratings: [{ liked: true, seed: 5, length: 'loop' }],
  })

  // The sound itself is there after a reload, before anything is made again.
  await page.reload()
  await openTab(page, 'Saved (1)')
  const saved = page.getByRole('region', { name: 'Saved songs' })
  const [file] = await Promise.all([page.waitForEvent('download'), saved.getByRole('link', { name: /WAV/ }).first().click()])
  expect(file.suggestedFilename()).toMatch(/-seed5-loop.*\.wav$/)
  expect((await readFile(await file.path())).equals(original)).toBe(true)
  await saved.getByRole('button', { name: /^Play/ }).click()
  await expect(saved.getByRole('button', { name: /^Stop/ })).toBeVisible()
  await saved.getByRole('button', { name: /^Delete/ }).click()
  await saved.getByRole('button', { name: 'Yes, delete' }).click()
  await expect(saved.getByRole('listitem')).toHaveCount(0)
})

test('gives the loop of a song long before the song', async ({ page }) => {
  test.setTimeout(RENDER * 2)
  await page.goto('./')
  await choose(page, 'Style', 'Hard Experimental Trap')
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(loopLink(page)).toBeVisible({ timeout: RENDER })
  await expect(page.getByRole('link', { name: 'Song WAV' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  // The tempo and key of the seed are known with the loop: its name and a voice over it depend on them.
  await expect(loopLink(page)).toHaveAttribute('download', /^hard-weight-draft-\d+bpm-[A-G](sharp)?-seed\d+-2min-loop\.wav$/)
  await openTab(page, 'Lyrics and vocals')
  await page.locator('input[type=file]').setInputFiles({ name: 'verse.wav', mimeType: 'audio/wav', buffer: tone() })
  await expect(page.getByText('verse.wav')).toBeVisible()
  await openTab(page, 'Generator')
  await expect(page.getByRole('link', { name: 'Song WAV' })).toBeVisible({ timeout: RENDER })
  await openTab(page, 'Lyrics and vocals')
  // The loop that was started goes on, with its voice.
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await expect(page.getByText('verse.wav')).toBeVisible()
})

test('offers loops and songs of two minutes', async ({ page }) => {
  await page.goto('./')
  await row(page, 'Length').click()
  const lengths = page.getByRole('dialog', { name: 'Length' })
  await expect(lengths.getByRole('button', { name: '2 min' })).toBeVisible()
  await expect(lengths.getByRole('button', { name: '3 min' })).toHaveCount(0)
})

test('@phone fits the screen', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Make song' })).toBeVisible()
  await row(page, 'Melody').click()
  await expect(page.getByRole('dialog', { name: 'Melody' })).toBeVisible()
  const width = page.viewportSize()!.width
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  expect(await page.getByRole('tablist').evaluate((tabs) => tabs.scrollWidth - tabs.clientWidth)).toBe(0)
})
