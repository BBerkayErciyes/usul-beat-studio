import { chromium } from '@playwright/test'
import { appendFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
const out = process.argv[2]; writeFileSync(out, '')
const log = (...a) => appendFileSync(out, a.join(' ') + '\n')
const server = spawn('node', ['scripts/serve-demo.mjs'], { stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2000))
const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await c.newPage()
let bytes = 0; const bad = []
const cdp = await c.newCDPSession(p); await cdp.send('Network.enable'); cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength))
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && bad.push(m.text())); p.on('pageerror', (e) => bad.push('PAGE ' + e))
p.on('requestfailed', (r) => bad.push('FAILED ' + r.url())); p.on('response', (r) => r.status() >= 400 && bad.push(r.status() + ' ' + r.url()))
let t = Date.now(); const since = () => ((Date.now() - t) / 1000).toFixed(1)
await p.goto('http://127.0.0.1:15175'); await p.getByRole('button', { name: 'Make song' }).waitFor(); log('form', since(), 's', (bytes / 1e6).toFixed(1), 'MB')
await p.getByText('The generator is ready').waitFor({ timeout: 120000 }); log('ready', since(), 's', (bytes / 1e6).toFixed(1), 'MB')
async function make(style, length, seed, rhythm) {
  await p.getByRole('radio', { name: new RegExp('^' + style + ' ?\\d') }).check()
  await p.getByRole('group', { name: 'Length' }).getByText(length, { exact: true }).click()
  await p.getByRole('textbox', { name: 'Seed' }).fill(String(seed))
  if (rhythm) await p.getByRole('combobox', { name: 'Rhythm' }).selectOption(rhythm)
  t = Date.now(); await p.getByRole('button', { name: 'Make song' }).click()
  await p.getByText('seed ' + seed + ' ').first().waitFor()
  const done = p.getByRole('link', { name: 'MIDI' }), failed = p.getByRole('alert')
  await done.or(failed).first().waitFor({ timeout: 240000 })
  log(style, length, seed, rhythm ?? '', since(), 's', (await failed.count()) ? 'ALERT ' + (await failed.first().innerText()) : 'ok')
}
try {
  let s = 100
  for (const style of ['Atmospheric Dark Trap', 'Atmospheric Dark Trap, rich', 'Hard Experimental Trap', 'Drill', 'Boom Bap', 'Melodic Trap', 'Memphis Phonk']) await make(style, 'Loop', s++)
  await make('Boom Bap', 'Loop', 104, 'half_time')
  await make('Drill', '2 min', 120); await make('Memphis Phonk', '2 min', 121)
  t = Date.now(); await p.reload(); await p.getByRole('link', { name: 'MIDI' }).waitFor({ timeout: 240000 }); log('reload, made again', since(), 's')
} catch (e) { log('ERROR', String(e).slice(0, 600)) }
log('problems', JSON.stringify([...new Set(bad)], null, 1)); await b.close(); server.kill(); log('end')
