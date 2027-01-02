import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Job } from '../api/beatApi.ts'
import { job } from '../test/fixtures.ts'
import { Lyrics } from './Lyrics.tsx'

const INFO = {
  bpm: 144,
  key: 'F',
  mode: 'natural_minor',
  seconds: 60,
  sections: [
    { name: 'intro', start: 0, bars: 4 },
    { name: 'hook', start: 7, bars: 4 },
    { name: 'verse_b', start: 14, bars: 8 },
    { name: 'hook_last', start: 28, bars: 4 },
    { name: 'outro', start: 35, bars: 2 },
  ],
}

const [INTRO, HOOK, VERSE, LAST_HOOK] = [0, 1, 2, 3]
const show = (chosen: number, of: Job = job()) => {
  const view = render(<Lyrics job={of} info={INFO} chosen={chosen} />)
  return { ...view, choose: (next: number) => view.rerender(<Lyrics job={of} info={INFO} chosen={next} />) }
}
const area = (name: string) => screen.getByRole<HTMLTextAreaElement>('textbox', { name })
const bars = (name: string) => within(screen.getByRole('list', { name: `Bars of ${name}` })).getAllByRole('listitem')

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

test('has a line for each bar of the chosen part', () => {
  const { choose } = show(HOOK)
  expect(screen.getAllByRole('textbox')).toHaveLength(1)
  expect(bars('Hook at 0:07')).toHaveLength(4)
  // The hook takes the lower half.
  expect(screen.getByText('4 bars of 1.67 s, 7 to 8 syllables each')).toBeInTheDocument()
  choose(VERSE)
  expect(bars('Verse at 0:14')).toHaveLength(8)
  expect(screen.getByText('8 bars of 1.67 s, 7 to 10 syllables each')).toBeInTheDocument()
})

test('says that an intro has no words', () => {
  show(INTRO)
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByText(/Nobody raps in this part/)).toBeInTheDocument()
})

test('says what is found in each bar', async () => {
  show(VERSE)
  await userEvent.type(area('Verse at 0:14'), 'sokaklar hep karanlık{enter}biz bunu yarattık{enter}saat 3')
  const [first, second, third] = bars('Verse at 0:14')
  expect(first).toHaveTextContent('7 syllables')
  expect(second).toHaveTextContent('6 syllables, 1 too few, strong rhyme of 3 syllables with bar 1')
  expect(third).toHaveTextContent('Not counted. Write it as it is said: 3')
})

test('another scheme compares other bars, and another flow has another range', async () => {
  show(VERSE)
  await userEvent.type(area('Verse at 0:14'), 'duman{enter}deniz{enter}zaman')
  expect(bars('Verse at 0:14')[2]).not.toHaveTextContent('with bar')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rhyme scheme of Verse at 0:14' }), 'ABAB')
  expect(bars('Verse at 0:14')[2]).toHaveTextContent('rhyme with bar 1')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Flow' }), 'Dense')
  expect(screen.getByText('8 bars of 1.67 s, 10 to 13 syllables each')).toBeInTheDocument()
})

test('a line without a bar is named', async () => {
  show(HOOK)
  await userEvent.type(area('Hook at 0:07'), 'a{enter}b{enter}c{enter}d{enter}zaman')
  expect(bars('Hook at 0:07')).toHaveLength(5)
  expect(bars('Hook at 0:07')[4]).toHaveTextContent('no bar left for this line')
})

test('a later hook can take the text of the first one', async () => {
  const { choose } = show(HOOK)
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  choose(LAST_HOOK)
  await userEvent.click(screen.getByRole('button', { name: 'Take the text of the first hook' }))
  expect(area('Hook 2 at 0:28')).toHaveValue('bu gece')
  expect(screen.queryByRole('button', { name: 'Take the text of the first hook' })).toBeNull()
})

test('the text comes back for the same song with other sounds, and for no other song', async () => {
  const { unmount } = show(HOOK)
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  unmount()

  const again = show(HOOK, job({ id: 'another', layers: { kick: 'off' }, bpm: 150 }))
  expect(area('Hook at 0:07')).toHaveValue('bu gece')
  again.unmount()

  show(HOOK, job({ seed: 8 }))
  expect(area('Hook at 0:07')).toHaveValue('')
})

test('is deleted only after a question', async () => {
  show(HOOK)
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  await userEvent.click(screen.getByRole('button', { name: 'Delete text' }))
  expect(area('Hook at 0:07')).toHaveValue('bu gece')
  await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
  expect(area('Hook at 0:07')).toHaveValue('')
  expect(localStorage).toHaveLength(0)
})

test('says when the browser cannot keep the text', async () => {
  show(HOOK)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  await userEvent.type(area('Hook at 0:07'), 'a')
  expect(screen.getByText('The text could not be stored')).toBeInTheDocument()
  expect(area('Hook at 0:07')).toHaveValue('a')
})

test('ignores what it cannot read', () => {
  localStorage.setItem('usul-beat-lyrics:dark-atmos-draft:7:2min', '{"flow":"normal"')
  show(HOOK)
  expect(area('Hook at 0:07')).toHaveValue('')
})
