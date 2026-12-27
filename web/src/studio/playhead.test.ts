import { expect, test } from 'vitest'
import { createTimeline } from '../beat/timeline.ts'
import { light, moveAt } from './playhead.ts'

const timeline = createTimeline([9, 8], [2, 2, 2, 3], 8)
const total = 8 * 2160

test('a group is lit when the playhead crosses its line in the grid', () => {
  expect(moveAt(timeline, 455 / total, false).lit.group).toBe(0)
  expect(moveAt(timeline, 457 / total, false).lit.group).toBe(1)
  expect(moveAt(timeline, 457 / total, false).at.group).toBe(0)
  expect(moveAt(timeline, 2140 / total, false)).toMatchObject({ at: { bar: 0 }, lit: { bar: 1, group: 0 } })
})

test('with reduced motion the playhead stands on the beat', () => {
  expect(moveAt(timeline, (2160 + 479) / total, true).at).toEqual({ bar: 1, tick: 240, group: 0 })
  expect(moveAt(timeline, (2160 + 480) / total, true).at).toEqual({ bar: 1, tick: 480, group: 1 })
})

test('marks the sounding strokes and the lit group, and clears them at the end', () => {
  const root = document.createElement('div')
  root.innerHTML = `
    <i id="now" data-bar="1" data-tick="480"></i>
    <i id="other-bar" data-bar="0" data-tick="480"></i>
    <i id="later" data-bar="1" data-tick="720"></i>
    <i id="group" data-bar="1" data-group="1"></i>
    <i id="drum-group" data-group="1"></i>
    <i id="drum-group-2" data-group="2"></i>`
  const ids = (attribute: string) => [...root.querySelectorAll(`[${attribute}]`)].map((each) => each.id)

  light(root, moveAt(timeline, (2160 + 490) / total, false))
  expect(ids('data-hit')).toEqual(['now'])
  expect(ids('data-lit')).toEqual(['group', 'drum-group'])

  light(root, null)
  expect(ids('data-hit')).toEqual([])
  expect(ids('data-lit')).toEqual([])
})
