// Holds the measurements of run.mjs and compare_playback.py against the limits of docs/validation/editor-playback.md.
//   node measure/report.mjs DIRECTORY
// Prints a table, and one line that starts with RESULT. Ends with 1 when a limit is missed.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [directory] = process.argv.slice(2)
const read = (name) => JSON.parse(readFileSync(join(directory, name), 'utf8'))
const { case: name, browser, present, opening, parts, memory, mixer } = read('times.json')
const closeness = read('closeness.json').parts

const edits = parts.flatMap((part) => part.edits.map((edit) => ({ ...edit, ...edit.heard[edit.track] })))
const of = (way, isRushed) => edits.filter((edit) => edit.way === way && (isRushed === undefined || edit.isRushed === isRushed)).map(({ ms }) => ms)
const settled = edits.flatMap(({ track, heard }) => Object.entries(heard).filter(([other]) => other !== track).map(([, { ms }]) => ms))
/** The time that 95 of 100 stay under. */
const most = (times) => (times.length ? [...times].sort((a, b) => a - b)[Math.ceil(0.95 * times.length) - 1] : undefined)
const highest = (numbers) => (numbers.length ? Math.max(...numbers) : undefined)
const round = (value, digits = 0) => (value === undefined ? undefined : Number(value.toFixed(digits)))
const kept = [opening.kept, ...parts.flatMap(({ shown }) => (shown ? [shown.kept] : []))]

const rows = [
  ['L1 opening, s', round(opening.playable, 1), Math.min(30, round(1.1 * present.seconds, 1))],
  ['M1 memory of the page, MB', memory, 1000],
  ['M2 voices and buffers, MB', round(highest(kept.map(({ voices, buffers }) => (voices + buffers) / 1e6))), 200],
  ['D1 known sound, ms', round(most(of('known'))), 100],
  ['D2 new sound, ms', round(most(of('new', false))), 500],
  ['D3 whole track, ms', round(most(of('whole'))), 3000],
  ['D3 settled, ms', round(most(settled)), 3000],
  ['C1 track, dB', highest(closeness.flatMap(({ tracks }) => Object.values(tracks))), -80],
  ['C2 part, dB', highest(closeness.map(({ part }) => part)), -60],
  ['C3 part after the master, dB', highest(closeness.map(({ master }) => master)), -40],
  ['C4 loudness, LU', highest(closeness.flatMap(({ loudness }) => (loudness === undefined ? [] : [Math.abs(loudness)]))), 0.5],
  ['P1 mixer, s for 1 s', round(highest(mixer.map((part) => part.mixer)), 3), 0.25],
].map(([what, value, limit]) => ({ what, value, limit, holds: value === undefined || value <= limit }))

const more = {
  present: { seconds: round(present.seconds, 1), memory: present.memory },
  opening: { loaded: round(opening.loaded, 1), opened: round(opening.opened, 1), complete: round(opening.complete, 1) },
  counts: { known: of('known').length, new: of('new', false).length, whole: of('whole').length, newWhileBusy: of('new', true).length },
  newWhileBusy: round(most(of('new', true))),
  slowest: { known: round(highest(of('known'))), new: round(highest(of('new', false))), whole: round(highest(of('whole'))) },
  played: mixer.map(({ played }) => played).filter((value) => value !== undefined && value !== null).map((value) => round(value, 1)),
  sizes: kept.map(({ voices, buffers }) => [round(voices / 1e6), round(buffers / 1e6)]),
  shown: parts.flatMap(({ shown }) => (shown ? [round(shown.playable, 1)] : [])),
  wholes: edits.filter(({ way }) => way === 'whole').map(({ track, ms }) => [track, round(ms)]),
  slowKnown: parts.flatMap(({ index, edits }) => edits.flatMap(({ track, heard }) => (heard[track].way === 'known' && heard[track].ms > 60 ? [[index, track, round(heard[track].ms)]] : []))),
  loudness: closeness.map(({ name, loudness }) => [name, loudness]),
}
console.log(`## ${name}, ${browser}\n\n| | Measured | Limit | |\n| --- | --- | --- | --- |`)
for (const { what, value, limit, holds } of rows) console.log(`| ${what} | ${value ?? 'none'} | ${limit} | ${holds ? 'holds' : '**missed**'} |`)
console.log(`\n\`\`\`\n${JSON.stringify(more)}\n\`\`\``)
console.log(`RESULT ${JSON.stringify({ name, browser, rows, more })}`)
process.exit(rows.every(({ holds }) => holds) ? 0 : 1)
