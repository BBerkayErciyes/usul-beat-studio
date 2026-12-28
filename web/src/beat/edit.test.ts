import { describe, expect, test } from 'vitest'
import { existingCell, moveCell } from './cursor.ts'
import {
  addEvent,
  isSameEdit,
  isSilent,
  missingAnchors,
  NEUTRAL_MIX,
  newEvent,
  nextStrength,
  placeHit,
  rowsFor,
  semitonesOf,
  STRENGTHS,
  toggleEvent,
  withControl,
  withVelocity,
  type BeatEvent,
  type Edit,
} from './edit.ts'
import { changeHistory, isChanged, startHistory } from './history.ts'
import { createTimeline } from './timeline.ts'

const roman = createTimeline([9, 8], [2, 2, 2, 3], 8)
const maqsum = createTimeline([4, 4], [2, 2], 8)
const TOTAL = 17_280
const anchor: BeatEvent = { gridTick: 480, offset: -4, stroke: 'dum', role: 'anchor', velocity: 104 }

describe('events', () => {
  test('a stroke is added on the grid and removed again, the others keep their values', () => {
    const added = toggleEvent([anchor], { stroke: 'tek', gridTick: 120 }, 80, TOTAL)
    expect(added).toEqual([anchor, { gridTick: 120, offset: 0, stroke: 'tek', role: 'user', velocity: 80 }])
    expect(added[0]).toBe(anchor)
    expect(toggleEvent(added, { stroke: 'tek', gridTick: 120 }, 80, TOTAL)).toEqual([anchor])
  })

  test('a place that is taken stays as it is', () => {
    const events = [newEvent('tek', 0, 80, 1)]
    expect(addEvent(events, newEvent('tek', 0, 100), TOTAL)).toBe(events)
    // One tick apart, around the end of the loop.
    expect(addEvent(events, newEvent('tek', 17_160, 80, 121), TOTAL)).toBe(events)
    expect(addEvent(events, newEvent('dum', 0, 80), TOTAL)).toHaveLength(2)
  })

  test('strength goes around, and a stroke keeps its timing', () => {
    expect(nextStrength(20)).toBe(STRENGTHS.normal)
    expect(nextStrength(80)).toBe(STRENGTHS.strong)
    expect(nextStrength(112)).toBe(STRENGTHS.soft)
    const events = [anchor]
    expect(withVelocity(events, anchor, 45)).toEqual([{ ...anchor, velocity: 45 }])
    expect(withVelocity(events, { stroke: 'ka', gridTick: 0 }, 45)).toBe(events)
  })

  test('says which main strokes are missing', () => {
    const filler = newEvent('tek', 120, 60)
    const kick: BeatEvent = { ...anchor, stroke: 'kick' }
    expect(missingAnchors([anchor, filler, kick], [])).toEqual([anchor])
    expect(missingAnchors([anchor], [newEvent('dum', 480, 60)])).toEqual([])
  })

  test('trap drums belong to 4/4', () => {
    expect(rowsFor(roman)).toEqual(['ka', 'tek', 'dum'])
    expect(rowsFor(maqsum)).toHaveLength(8)
  })
})

describe('placeHit', () => {
  test.each([
    [130, true, { gridTick: 120, offset: 0 }],
    [130, false, { gridTick: 120, offset: 10 }],
    [170, false, { gridTick: 120, offset: 50 }],
    [190.4, false, { gridTick: 240, offset: -50 }],
    [180, false, { gridTick: 240, offset: -59 }],
    // The end of the loop belongs to the first step.
    [17_250, true, { gridTick: 0, offset: 0 }],
    [17_250, false, { gridTick: 0, offset: -30 }],
    [-30, false, { gridTick: 0, offset: -30 }],
    [120, false, { gridTick: 120, offset: 0 }],
  ])('tick %d, quantize %s', (tick, quantize, place) => {
    expect(placeHit(tick, roman, quantize)).toEqual(place)
  })
})

describe('mix', () => {
  test('a control that is neutral again leaves no trace', () => {
    const changed = withControl(NEUTRAL_MIX, 'tek', { gainDb: 3 })
    expect(changed.strokes).toEqual([{ stroke: 'tek', gainDb: 3, semitones: 0, muted: false }])
    expect(withControl(changed, 'tek', { gainDb: 0 })).toEqual(NEUTRAL_MIX)
  })

  test('the darbuka is one drum', () => {
    const mix = { ...withControl(NEUTRAL_MIX, 'dum', { semitones: 0.5 }), darbukaSemitones: -2 }
    expect([semitonesOf(mix, 'dum'), semitonesOf(mix, 'ka'), semitonesOf(mix, 'kick')]).toEqual([-1.5, -2, 0])
  })

  test('a beat with every used instrument muted is silent', () => {
    const mix = withControl(NEUTRAL_MIX, 'dum', { muted: true })
    expect(isSilent({ events: [anchor], mix })).toBe(true)
    expect(isSilent({ events: [anchor, newEvent('tek', 0, 80)], mix })).toBe(false)
    expect(isSilent({ events: [], mix: NEUTRAL_MIX })).toBe(true)
  })
})

describe('history', () => {
  const original: Edit = { events: [anchor], mix: NEUTRAL_MIX, kit: 'darbuka-deep' }
  const step = (velocity: number): Edit => ({ ...original, events: [{ ...anchor, velocity }] })

  test('undo, redo, and a new change that ends redo', () => {
    let history = startHistory(original)
    history = changeHistory(history, { type: 'change', edit: step(1) })
    history = changeHistory(history, { type: 'change', edit: step(2) })
    history = changeHistory(history, { type: 'undo' })
    expect(history.present).toEqual(step(1))
    history = changeHistory(history, { type: 'redo' })
    expect(history.present).toEqual(step(2))
    history = changeHistory(history, { type: 'undo' })
    history = changeHistory(history, { type: 'change', edit: step(3) })
    expect(history.future).toEqual([])
    history = changeHistory(changeHistory(history, { type: 'undo' }), { type: 'undo' })
    expect(history.present).toBe(original)
    expect(changeHistory(history, { type: 'undo' })).toBe(history)
  })

  test('changes with the same tag are one step', () => {
    let history = startHistory(original)
    for (const velocity of [1, 2, 3]) {
      history = changeHistory(history, { type: 'change', edit: step(velocity), tag: 'take 1' })
    }
    history = changeHistory(history, { type: 'change', edit: step(4), tag: 'take 2' })
    expect(history.past).toHaveLength(2)
    history = changeHistory(changeHistory(history, { type: 'undo' }), { type: 'undo' })
    expect(history.present).toBe(original)
  })

  test('a change that was taken back by hand is no change', () => {
    const history = changeHistory(startHistory(original), {
      type: 'change',
      edit: { ...original, events: [{ ...anchor, role: 'user' }] },
    })
    expect(isChanged(history)).toBe(false)
    expect(isSameEdit(original, step(3))).toBe(false)
    expect(isSameEdit(original, { ...original, kit: 'darbuka-dry' })).toBe(false)
  })
})

describe('moving through the grid', () => {
  const between = newEvent('closed_hat', 60, 40)
  const shape = { timeline: maqsum, rows: rowsFor(maqsum), events: [between], barsPerLine: 2 }

  test('left and right stop at hits between two steps and go around the loop', () => {
    const at = (gridTick: number) => ({ stroke: 'closed_hat' as const, gridTick })
    expect(moveCell(at(0), 'right', shape)).toEqual(at(60))
    expect(moveCell(at(60), 'right', shape)).toEqual(at(120))
    expect(moveCell(at(0), 'left', shape)).toEqual(at(15_360 - 120))
  })

  test('up and down go on in the next line', () => {
    expect(moveCell({ stroke: 'ka', gridTick: 240 }, 'down', shape)).toEqual({ stroke: 'tek', gridTick: 240 })
    expect(moveCell({ stroke: 'kick', gridTick: 240 }, 'down', shape)).toEqual({
      stroke: 'ka',
      gridTick: 240 + 2 * 1920,
    })
    expect(moveCell({ stroke: 'ka', gridTick: 240 }, 'up', shape)).toEqual({
      stroke: 'kick',
      gridTick: 6 * 1920 + 240,
    })
  })

  test('a removed hit leaves the cursor on its step', () => {
    expect(existingCell(between, [between], maqsum)).toEqual({ stroke: 'closed_hat', gridTick: 60 })
    expect(existingCell(between, [], maqsum)).toEqual({ stroke: 'closed_hat', gridTick: 0 })
  })
})
