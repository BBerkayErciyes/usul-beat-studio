import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { changed, draftOf, redone, undone } from './draft.ts'
import { quantized } from './keys.ts'
import {
  added,
  BASS,
  canPlay,
  differing,
  edit,
  family,
  felt,
  inCell,
  laneNotes,
  lanesOf,
  monophonic,
  newHit,
  newNote,
  notesOf,
  restored,
  rolled,
  sameSong,
  slid,
  STEP,
  withGains,
  type Note,
  type Song,
} from './song.ts'

/** Hooks and verses of a generated boom bap song, with swing and a late snare, and its loop. */
const SONG = JSON.parse(readFileSync('src/test/song.json', 'utf8')) as Song
const HOOK = SONG.song.parts.findIndex(({ name }) => name === 'hook')
const hook = SONG.song.parts[HOOK]
const KICK = { lane: 'kick', track: 'kick' }

const bass = (tick: number, length: number, slides = false, pitch = 30): Note => [tick, length, pitch, 100, '', slides, 0]
/** The rules of SongRules.java and edited.py that an edit could break. */
function check(song: Song) {
  for (const part of [...song.song.parts, ...song.loop!.parts]) {
    for (const [track, notes] of Object.entries(part.tracks)) {
      let end = -1
      for (const [tick, length, , velocity, lane, slides] of notes) {
        expect(Number.isInteger(tick) && tick >= 0 && tick < part.bars * 1920).toBe(true)
        expect(velocity >= 1 && velocity <= 127 && length >= 1).toBe(true)
        expect(lane === '').toBe(track === BASS)
        if (track !== BASS) continue
        expect(tick).toBeGreaterThanOrEqual(end)
        if (slides) expect(tick).toBe(end)
        end = tick + length
      }
    }
  }
}

describe('the grid', () => {
  test('every hit of the generator belongs to one cell, the one of its step', () => {
    for (const part of SONG.song.parts) {
      for (const lane of lanesOf(SONG, part)) {
        const notes = laneNotes(part, lane)
        const cells = Array.from({ length: part.bars * 16 }, (_, step) => inCell(part, lane.track, notes, step * STEP, STEP))
        expect(cells.flat()).toHaveLength(notes.length)
      }
    }
  })

  test('a new hit has the swing, the delay and the velocity of its neighbours', () => {
    expect(hook.swing).toBeGreaterThan(0)
    const lane = lanesOf(SONG, hook).find(({ lane: name }) => laneNotes(hook, { lane: name, track: 'hats' }).length > 8)!
    for (const note of laneNotes(hook, lane)) {
      const step = Math.floor((note[0] - (hook.late.hats ?? 0) + 1) / STEP)
      if (Math.abs(felt(hook, 'hats', step * STEP) - note[0]) > 1) continue // Between two steps.
      const alike = laneNotes(hook, lane).filter(([tick]) => Math.abs((tick % 1920) - (note[0] % 1920)) <= 1).map((each) => each[3])
      const again = newHit(hook, lane, step * STEP)
      expect(Math.abs(again[0] - note[0])).toBeLessThanOrEqual(1)
      expect(again[3]).toBeGreaterThanOrEqual(Math.min(...alike))
      expect(again[3]).toBeLessThanOrEqual(Math.max(...alike))
    }
  })

  test('a roll takes the place of what stood there', () => {
    const roll = [0, 40, 80, 120, 160, 200].map((tick) => [tick, 40, 90, 0] as const)
    const next = rolled(hook, 960, roll)
    const inside = inCell(hook, 'hats', next.filter((note) => note[4] === 'closed_hat'), 960, 2 * STEP)
    expect(inside).toHaveLength(6)
    check(edit(SONG, HOOK, 'hats', next, 'every'))
  })
})

describe('an edit', () => {
  const kicks = (song: Song, at: number) => notesOf(song.song.parts[at], 'kick')
  const without = notesOf(hook, 'kick').slice(1)

  test('goes to every hook whose bar was the same, and to the loop', () => {
    const next = edit(SONG, HOOK, 'kick', without, 'every')
    const first = notesOf(hook, 'kick')[0]
    const bar = (notes: readonly Note[]) => JSON.stringify(notes.filter(([tick]) => tick < 1920))
    let followers = 0
    for (const at of family(SONG, HOOK)) {
      const wasSame = bar(kicks(SONG, at)) === bar(notesOf(hook, 'kick'))
      followers += Number(wasSame)
      if (wasSame) expect(kicks(next, at).some(([tick]) => tick === first[0])).toBe(false)
      else expect(kicks(next, at)).toBe(kicks(SONG, at))
    }
    expect(followers).toBeGreaterThan(1)
    expect(notesOf(next.loop!.parts[0], 'kick').length).toBe(notesOf(SONG.loop!.parts[0], 'kick').length - 1)
    // Nothing else is touched, not even copied.
    SONG.song.parts.forEach((part, at) => {
      if (!family(SONG, HOOK).includes(at)) expect(next.song.parts[at]).toBe(part)
    })
    expect(notesOf(next.song.parts[HOOK], 'hats')).toBe(notesOf(hook, 'hats'))
    check(next)
  })

  test('stays in one part when that is asked, and the page can name the others', () => {
    const next = edit(SONG, HOOK, 'kick', without, 'one')
    const others = family(SONG, HOOK).filter((at) => at !== HOOK)
    for (const at of others) expect(kicks(next, at)).toBe(kicks(SONG, at))
    expect(differing(next, HOOK, 'kick')).toEqual(others)
  })

  test('that changes nothing gives the same song', () => {
    expect(edit(SONG, HOOK, 'kick', [...notesOf(hook, 'kick')], 'every')).toBe(SONG)
    const back = edit(edit(SONG, HOOK, 'kick', without, 'every'), HOOK, 'kick', notesOf(hook, 'kick'), 'every')
    expect(sameSong(back, SONG)).toBe(true)
  })

  test('can be taken back for one track, or for all parts of the name', () => {
    const next = edit(edit(SONG, HOOK, 'kick', [], 'every'), HOOK, 'snare', [], 'every')
    const kicksBack = restored(next, SONG, HOOK, 'kick', 'every')
    expect(sameSong(kicksBack, edit(SONG, HOOK, 'snare', [], 'every'))).toBe(true)
    expect(sameSong(restored(kicksBack, SONG, HOOK, 'snare', 'every'), SONG)).toBe(true)
    expect(restored(SONG, SONG, HOOK, 'kick', 'every')).toBe(SONG)
  })

  test('that takes everything away cannot be saved', () => {
    const empty = Object.keys(hook.tracks).reduce((song, track) => edit(song, HOOK, track, [], 'one'), SONG)
    expect(canPlay(SONG)).toBe(true)
    expect(canPlay(empty)).toBe(false)
  })

  test('many of them in any order keep the rules', () => {
    let seed = 1
    const random = (below: number) => (seed = (seed * 48_271) % 2_147_483_647) % below
    let song = SONG
    for (let round = 0; round < 300; round++) {
      const at = random(song.song.parts.length)
      const part = song.song.parts[at]
      const scope = random(2) ? 'every' : 'one'
      const tick = random(part.bars * 16) * STEP
      const notes = notesOf(part, BASS)
      const any = notes[random(notes.length || 1)]
      const kind = random(5)
      if (kind === 0) song = edit(song, at, 'kick', added(notesOf(part, 'kick'), newHit(part, KICK, tick)), scope)
      else if (kind === 1) song = edit(song, at, BASS, added(notes, newNote(part, BASS, tick, 28 + random(24))), scope)
      else if (kind === 2) song = edit(song, at, BASS, (any && slid(notes, any[0])) ?? notes, scope)
      else if (kind === 3) song = edit(song, at, BASS, notes.filter((note) => note !== any), scope)
      else song = edit(song, at, BASS, notes.map((note) => (note === any ? [note[0], 60 + random(3000), ...note.slice(2)] as unknown as Note : note)), scope)
    }
    check(song)
  })
})

describe('the 808', () => {
  test('plays one note at a time', () => {
    expect(monophonic([bass(0, 960), bass(480, 480)])).toEqual([bass(0, 480), bass(480, 480)])
    // The later one of two at the same time counts.
    expect(monophonic([bass(0, 100), bass(0, 200, false, 35)])).toEqual([bass(0, 200, false, 35)])
  })

  test('slides only from a note that it touches', () => {
    expect(monophonic([bass(0, 300), bass(480, 480, true)])[1][5]).toBe(false)
    const tied = slid([bass(0, 300), bass(480, 480)], 480)!
    expect(tied).toEqual([bass(0, 480), bass(480, 480, true)])
    expect(slid(tied, 480)![1][5]).toBe(false)
    expect(slid(tied, 0)).toBeNull()
  })
})

test('the levels of the original stay, and those of an earlier edit too', () => {
  const [own, given] = [{ main: { kick: 1 }, switch: {} }, { main: { kick: 2 }, switch: {} }]
  const first = withGains(SONG, own, own)
  expect([first.song.gains, first.loop!.gains]).toEqual([own, own])
  expect(withGains(first, given, given).song.gains).toEqual(own)
})

test('undo and redo, with a drag as one step', () => {
  const songs = [1, 2, 3, 4].map((count) => edit(SONG, HOOK, 'kick', notesOf(hook, 'kick').slice(count), 'one'))
  let draft = changed(draftOf(SONG), songs[0])
  draft = changed(changed(draft, songs[1], 'drag'), songs[2], 'drag')
  expect(undone(draft).song).toBe(songs[0])
  expect(undone(undone(draft)).song).toBe(SONG)
  expect(undone(undone(undone(draft))).song).toBe(SONG)
  expect(redone(undone(draft)).song).toBe(songs[2])
  expect(changed(undone(draft), songs[3]).future).toEqual([])
  expect(changed(draft, draft.song)).toBe(draft)
})

test('a played hit goes to the nearest place, and around the end', () => {
  expect([quantized(130, '16', 3840), quantized(130, 'triplet', 3840), quantized(130.4, 'off', 3840)]).toEqual([120, 160, 130])
  expect([quantized(3800, '16', 3840), quantized(-10, 'off', 3840)]).toEqual([0, 3830])
})
