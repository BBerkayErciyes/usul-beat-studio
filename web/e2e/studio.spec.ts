import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { choose, row, type } from './form.ts'

/** A song takes about a minute, and more on a small computer. */
const SONG_TIMEOUT = 360_000

const stop = (page: Page) => page.getByRole('button', { name: 'Stop', exact: true })
const openTab = (page: Page, name: string) => page.getByRole('tab', { name }).click()

async function make(page: Page, chosen: 'Loop' | '2 min', seed: string) {
  await page.goto('/')
  await choose(page, 'Length', chosen)
  await type(page, 'Tempo', '144')
  await choose(page, 'Key', 'F')
  await type(page, 'Seed', seed)
  await page.getByRole('button', { name: 'Make song' }).click()
}

async function download(page: Page, name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name }).click()])
  return { name: file.suggestedFilename(), content: await readFile(await file.path()) }
}

const accessibility = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations

test('makes a loop, plays it and gives its files', async ({ page }) => {
  await make(page, 'Loop', '5')
  await expect(page.getByRole('link', { name: 'Loop WAV' })).toBeVisible({ timeout: 120_000 })
  await expect(page.getByText('144 BPM · F harmonic minor · seed 5 · Loop')).toBeVisible()

  await page.getByRole('button', { name: 'Play' }).click()
  await expect(stop(page)).toBeVisible()
  await stop(page).click()
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible()

  const wav = await download(page, 'Loop WAV')
  expect(wav.name).toBe('dark-atmos-draft-144bpm-F-seed5-loop.wav')
  expect(wav.content.subarray(0, 4).toString()).toBe('RIFF')
  expect((await download(page, 'MIDI')).content.subarray(0, 4).toString()).toBe('MThd')
  await page.getByRole('button', { name: 'Make stems' }).click()
  await expect(page.getByRole('link', { name: 'Stems (ZIP)' })).toBeVisible({ timeout: 120_000 })
  expect((await download(page, 'Stems (ZIP)')).content.subarray(0, 2).toString()).toBe('PK')
  expect(await accessibility(page)).toEqual([])
})

test('rates a song and downloads the ratings', async ({ page }) => {
  await make(page, 'Loop', '5')
  const yes = page.getByRole('group', { name: 'Do you like this song?' }).getByRole('button', { name: 'Yes' })
  await yes.click({ timeout: 120_000 })
  await expect(yes).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(yes).toHaveAttribute('aria-pressed', 'true')
  const file = await download(page, 'Download all ratings')
  expect(file.name).toBe('ratings.json')
  expect(JSON.parse(file.content.toString()).ratings[0]).toMatchObject({ liked: true, seed: 5, length: 'loop' })
  expect(await accessibility(page)).toEqual([])
})

test('a voice stays with its beat when a layer changes, and not with another beat', async ({ page }) => {
  test.setTimeout(300_000)
  const again = async (change: () => Promise<unknown>) => {
    await page.getByRole('button', { name: 'Use these settings' }).click()
    await change()
    await page.getByRole('button', { name: 'Make song' }).click()
  }
  await make(page, 'Loop', '5')
  // A second of silence is refused, a second of a tone is not.
  const frames = Array.from({ length: 44_100 }, (_, i) => 12_000 * Math.sin(i / 8))
  const file = (samples: number[]) => {
    const wav = Buffer.alloc(44 + samples.length * 2)
    wav.write('RIFF', 0)
    wav.writeUInt32LE(36 + samples.length * 2, 4)
    wav.write('WAVEfmt ', 8)
    for (const [value, at] of [[16, 16], [44_100, 24], [88_200, 28], [samples.length * 2, 40]]) wav.writeUInt32LE(value, at)
    for (const [value, at] of [[1, 20], [1, 22], [2, 32], [16, 34]]) wav.writeUInt16LE(value, at)
    wav.write('data', 36)
    samples.forEach((sample, i) => wav.writeInt16LE(Math.round(sample), 44 + i * 2))
    return { name: 'verse.wav', mimeType: 'audio/wav', buffer: wav }
  }
  const open = page.locator('input[type=file]')
  await openTab(page, 'Lyrics and vocals')
  await open.setInputFiles(file(frames.map(() => 0)), { timeout: 120_000 })
  await expect(page.getByRole('alert')).toContainText('There is nothing to hear')
  await open.setInputFiles(file(frames))
  await expect(page.getByText('verse.wav')).toBeVisible()
  await expect(page.getByRole('alert')).toBeHidden()

  await openTab(page, 'Generator')
  await again(() => choose(page, 'Kick', 'Boom'))
  await expect(page.getByText('Kick: Boom')).toBeVisible()
  await openTab(page, 'Lyrics and vocals')
  await expect(page.getByText('verse.wav')).toBeVisible({ timeout: 120_000 })

  await openTab(page, 'Generator')
  await again(() => type(page, 'Seed', '8'))
  await expect(page.getByText(/seed 8 · Loop/)).toBeVisible()
  await openTab(page, 'Lyrics and vocals')
  await expect(open).toBeEnabled({ timeout: 120_000 })
  await expect(page.getByText('verse.wav')).toBeHidden()
})

test('says what to do when the layers that are left are silent', async ({ page }) => {
  await page.goto('/')
  await choose(page, 'Style', 'Boom Bap')
  await choose(page, 'Length', 'Loop')
  // This style has no atmosphere of its own.
  for (const layer of ['Kick', 'Snare and clap', 'Hats', '808 and bass', 'Pad', 'Melody', 'Counter melody', 'Texture']) {
    await choose(page, layer, 'off')
  }
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(page.getByRole('alert')).toContainText('put them back on auto', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Try again with all layers on auto' }).click()
  await expect(page.getByRole('alert')).toBeHidden()
  await expect(row(page, 'Kick')).toHaveAccessibleName('Kick: auto')
})

test('makes a full song, and switches between it and its loop', async ({ page }) => {
  test.setTimeout(SONG_TIMEOUT + 60_000)
  await make(page, '2 min', '6')
  // The loop comes first, and goes on when the song arrives.
  await expect(page.getByText('The loop is ready. The full song is being rendered')).toBeVisible({ timeout: 120_000 })
  await expect(page.getByRole('link', { name: 'Song WAV' })).toBeHidden()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(stop(page)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Song WAV' })).toBeVisible({ timeout: SONG_TIMEOUT })
  await expect(page.getByRole('link', { name: 'Loop WAV' })).toBeVisible()
  await expect(stop(page)).toBeVisible()
  await page.getByRole('group', { name: 'What to play' }).getByText('Full song').click()

  const parts = page.getByRole('group', { name: 'Parts of the song' })
  await expect(parts.getByRole('button')).toHaveCount(8)
  // A part is where the next play starts, and the song goes on while another page is open.
  await parts.getByRole('button').nth(1).click()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(stop(page)).toBeVisible()
  await expect(page.getByText(/^0:\d\d \/ [12]:\d\d$/)).toBeVisible()
  await openTab(page, 'Lyrics and vocals')
  await expect(page.getByRole('textbox', { name: /^Hook at/ })).toBeVisible()
  await parts.getByRole('button', { name: /^Verse at/ }).click()
  await expect(page.getByRole('textbox', { name: /^Verse at/ })).toBeVisible()
  await expect(stop(page)).toBeVisible()
  expect(await accessibility(page)).toEqual([])

  // The lyrics go along with the music, from the end of a part to the next one.
  const version = page.getByRole('group', { name: 'What to play' })
  await stop(page).click()
  await parts.getByRole('button', { name: /^Intro at/ }).click()
  await page.getByRole('checkbox', { name: 'Follow playback' }).check()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByText('Nobody raps in the part Intro. Still open: Verse.')).toBeVisible()
  await expect(page.getByRole('textbox', { name: /^Verse at/ })).toBeVisible()
  await expect(page.getByRole('textbox', { name: /^Hook at/ })).toBeVisible({ timeout: 30_000 })

  // The editor plays the part that is edited, or the song.
  await openTab(page, 'Editor')
  const editor = page.getByRole('tabpanel', { name: 'Editor' })
  await expect(editor.getByRole('group', { name: 'Drums', exact: true })).toBeVisible({ timeout: 120_000 })
  await version.getByText('Loop').click()
  await parts.getByRole('button', { name: 'Verse', exact: true }).click()
  await expect(editor.getByRole('heading', { name: 'Verse' })).toBeVisible()
  // Long before the preview is made.
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 5_000 })
  await version.getByText('Full song').click()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByText(/^0:\d\d \/ [12]:\d\d$/)).toBeVisible()
  expect(await accessibility(page)).toEqual([])
  await openTab(page, 'Generator')

  await version.getByText('Loop').click()
  await expect(parts).toBeHidden()
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(stop(page)).toBeVisible()

  // The song stays at its address, and its settings can be used again.
  await page.reload()
  await page.getByRole('button', { name: 'Use these settings' }).click()
  await expect(row(page, 'Seed')).toHaveAccessibleName('Seed: 6')
  expect(await accessibility(page)).toEqual([])
})

test('keeps a saved song until it is deleted, and an unsaved one until the next', async ({ page }) => {
  test.setTimeout(300_000)
  const saved = page.getByRole('region', { name: 'Saved songs' })
  await make(page, 'Loop', '11')
  await page.getByRole('button', { name: 'Save song' }).click({ timeout: 120_000 })
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled()
  await openTab(page, 'Lyrics and vocals')
  await page.getByRole('textbox', { name: 'Hook at 0:00' }).fill('sokaklar karanlık\nbiz bunu yarattık')
  await page.getByRole('button', { name: 'Save lyrics' }).click()
  await expect(page.getByText('Saved with the song')).toBeVisible()
  await openTab(page, 'Saved (1)')
  await expect(saved.getByRole('listitem')).toHaveCount(1)

  // The same song with one layer changed.
  await saved.getByRole('button', { name: /^Settings/ }).click()
  await expect(row(page, 'Seed')).toHaveAccessibleName('Seed: 11')
  await choose(page, 'Kick', 'Boom')
  await choose(page, 'Pad', 'off')
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(page.getByText('Kick: Boom, Pad: off')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save song' })).toBeVisible({ timeout: 120_000 })

  // The unsaved one goes with the next, and only its settings are in the history.
  await type(page, 'Seed', '12')
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(page.getByText(/seed 12 · Loop/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save song' })).toBeVisible({ timeout: 120_000 })
  await openTab(page, 'Saved')
  await expect(page.getByRole('region', { name: 'Current song' }).getByRole('listitem')).toHaveCount(1)
  await page.getByRole('region', { name: 'History, settings only' }).getByRole('button').first().click()
  await expect(page.getByText('The files of this song were deleted')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Make it again' })).toBeVisible()

  // The saved one still has its files.
  await openTab(page, 'Saved')
  await saved.getByRole('button', { name: /^Play/ }).click()
  await expect(saved.getByRole('button', { name: /^Stop/ })).toBeVisible()
  await saved.getByRole('button', { name: /^Lyrics/ }).click()
  await expect(saved.getByText('biz bunu yarattık')).toBeVisible()
  const [file] = await Promise.all([page.waitForEvent('download'), saved.getByRole('link', { name: /WAV/ }).click()])
  expect((await readFile(await file.path())).subarray(0, 4).toString()).toBe('RIFF')
  expect(await accessibility(page)).toEqual([])

  await saved.getByRole('button', { name: /^Delete/ }).click()
  await saved.getByRole('button', { name: 'Yes, delete' }).click()
  await expect(saved.getByText('Songs that you save stay here')).toBeVisible()
})

test('edits a loop, and the new song keeps its notes when it is saved', async ({ page }) => {
  test.setTimeout(400_000)
  await make(page, 'Loop', '5')
  await expect(page.getByRole('link', { name: 'Loop WAV' })).toBeVisible({ timeout: 120_000 })
  const original = await download(page, 'MIDI')
  await page.getByRole('button', { name: 'Edit drums and 808' }).click()
  const editor = page.getByRole('tabpanel', { name: 'Editor' })
  const drums = editor.getByRole('group', { name: 'Drums', exact: true })
  // The browser of this test has the security policy of the studio, so Python has to be allowed by it.
  await drums.getByRole('button', { name: /^Kick, .*velocity/ }).first().click({ timeout: 120_000 })
  await expect(page.getByText('Preview of Hook')).toBeVisible({ timeout: 120_000 })
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled()
  expect(await accessibility(page)).toEqual([])
  await editor.getByRole('button', { name: 'Make a new song' }).click()

  await expect(page.getByText('seed 5 · Loop · edited')).toBeVisible({ timeout: 120_000 })
  await expect(page.getByRole('link', { name: 'Loop WAV' })).toBeVisible({ timeout: 120_000 })
  const edited = await download(page, 'MIDI')
  expect(edited.content.equals(original.content)).toBe(false)
  await expect(page.getByRole('group', { name: 'Do you like this song?' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Save song' }).click()
  await openTab(page, 'Saved (1)')
  const saved = page.getByRole('region', { name: 'Saved songs' })
  await expect(saved.getByText('Loop, edited')).toBeVisible()
  await saved.getByRole('button', { name: /^Delete/ }).click()
  await saved.getByRole('button', { name: 'Yes, delete' }).click()
  await expect(saved.getByRole('listitem')).toHaveCount(0)
})

test('fits a small laptop: every setting, the button and the song are seen at once', async ({ page }) => {
  // 1366 by 768, without what the browser and the system take.
  await page.setViewportSize({ width: 1366, height: 620 })
  await page.goto('/')
  const box = async (locator: Locator) => (await locator.boundingBox())!
  const button = await box(page.getByRole('button', { name: 'Make song' }))
  expect(button.y + button.height).toBeLessThanOrEqual(620)
  const rows = page.getByRole('region', { name: 'Settings' }).locator('button[aria-expanded]')
  await expect(rows).toHaveCount(17)
  for (const each of await rows.all()) {
    const { y, height } = await box(each)
    expect(y + height).toBeLessThanOrEqual(button.y)
  }
  // What can be chosen stands beside the rows, and moves none of them.
  await row(page, 'Melody').click()
  expect(await box(page.getByRole('button', { name: 'Make song' }))).toEqual(button)
  await expect(page.getByRole('dialog', { name: 'Melody' }).getByRole('button', { name: /^auto/ })).toBeFocused()
  expect(await accessibility(page)).toEqual([])
  await page.keyboard.press('Escape')
  const settings = await box(page.getByRole('region', { name: 'Settings' }))
  const song = await box(page.getByRole('region', { name: 'Open song' }))
  expect([settings.x, song.y]).toEqual([0, settings.y])
  expect(song.x).toBe(settings.width)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366)
})

test('makes a loop of a new style, with the scale of its seed', async ({ page }) => {
  await page.goto('/')
  for (const name of ['Drill', 'Melodic Trap', 'Memphis Phonk', 'Boom Bap']) {
    await choose(page, 'Style', name)
    await expect(row(page, 'Style')).toHaveAccessibleName(`Style: ${name}`)
  }
  await choose(page, 'Length', 'Loop')
  await type(page, 'Seed', '2')
  await choose(page, 'Rhythm', 'Half time')
  await page.getByRole('button', { name: 'Make song' }).click()
  await expect(page.getByRole('link', { name: 'Loop WAV' })).toBeVisible({ timeout: 120_000 })
  await expect(page.getByRole('heading', { name: 'Boom Bap' })).toBeVisible()
  await expect(page.getByText('Rhythm: Half time')).toBeVisible()
  await expect(page.getByText(/^\d\d BPM · [A-G][#b]? [a-z ]+ · seed 2 · Loop$/)).toBeVisible()
})

test('does not send a tempo outside the style', async ({ page }) => {
  await page.goto('/')
  await type(page, 'Tempo', '100')
  await expect(page.getByText('Enter a whole number from 136 to 152, or nothing.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Make song' })).toBeDisabled()
})

test('speaks Turkish, and fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Türkçe' }).click()
  await expect(page.getByRole('button', { name: 'Şarkı yap' })).toBeVisible()
  await page.getByRole('button', { name: 'Melodi: otomatik', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Melodi', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(await accessibility(page)).toEqual([])
  await page.keyboard.press('Escape')
  for (const name of ['Generator', 'Editor', 'Söz ve vokal', 'Kayıtlı']) {
    await openTab(page, name)
    await expect(page.getByRole('tabpanel', { name })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    expect(await accessibility(page)).toEqual([])
  }
})

test('says when the server cannot be reached, and goes on when it is back', async ({ page }) => {
  const backend = process.env.BACKEND_CONTAINER
  test.skip(!backend, 'e2e/run.py names the container')
  execSync(`docker stop ${backend}`)
  try {
    await page.goto('/')
    await expect(page.getByRole('alert')).toContainText('The server cannot be reached')
  } finally {
    execSync(`docker start ${backend}`)
  }
  await expect(page.getByRole('button', { name: 'Make song' })).toBeVisible({ timeout: 90_000 })
})
