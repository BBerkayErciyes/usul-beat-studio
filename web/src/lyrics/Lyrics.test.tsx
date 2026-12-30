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

const show = (of: Job = job()) => {
  const view = render(<Lyrics job={of} info={INFO} />)
  const details = view.container.querySelector('details')!
  const wasOpen = details.open
  details.open = true
  return { ...view, wasOpen }
}
const area = (name: string) => screen.getByRole<HTMLTextAreaElement>('textbox', { name })
const bars = (name: string) => within(screen.getByRole('list', { name: `Bars of ${name}` })).getAllByRole('listitem')

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

test('has a line for each bar of the parts with words', () => {
  show()
  expect(screen.getAllByRole('textbox')).toHaveLength(3)
  expect(bars('Hook at 0:07')).toHaveLength(4)
  expect(bars('Verse at 0:14')).toHaveLength(8)
  // The hook takes the lower half.
  expect(screen.getAllByText('4 bars of 1.67 s, 7 to 8 syllables each')).toHaveLength(2)
  expect(screen.getByText('8 bars of 1.67 s, 7 to 10 syllables each')).toBeInTheDocument()
})

test('says what is found in each bar', async () => {
  show()
  await userEvent.type(area('Verse at 0:14'), 'sokaklar hep karanlık{enter}biz bunu yarattık{enter}saat 3')
  const [first, second, third] = bars('Verse at 0:14')
  expect(first).toHaveTextContent('7 syllables')
  expect(second).toHaveTextContent('6 syllables, 1 too few, strong rhyme of 3 syllables with bar 1')
  expect(third).toHaveTextContent('Not counted. Write it as it is said: 3')
})

test('another scheme compares other bars, and another flow has another range', async () => {
  show()
  await userEvent.type(area('Verse at 0:14'), 'duman{enter}deniz{enter}zaman')
  expect(bars('Verse at 0:14')[2]).not.toHaveTextContent('with bar')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rhyme scheme of Verse at 0:14' }), 'ABAB')
  expect(bars('Verse at 0:14')[2]).toHaveTextContent('rhyme with bar 1')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Flow' }), 'Dense')
  expect(screen.getByText('8 bars of 1.67 s, 10 to 13 syllables each')).toBeInTheDocument()
})

test('a line without a bar is named', async () => {
  show()
  await userEvent.type(area('Hook at 0:07'), 'a{enter}b{enter}c{enter}d{enter}zaman')
  expect(bars('Hook at 0:07')).toHaveLength(5)
  expect(bars('Hook at 0:07')[4]).toHaveTextContent('no bar left for this line')
})

test('a later hook can take the text of the first one', async () => {
  show()
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  await userEvent.click(screen.getByRole('button', { name: 'Take the text of the first hook' }))
  expect(area('Hook at 0:28')).toHaveValue('bu gece')
  expect(screen.queryByRole('button', { name: 'Take the text of the first hook' })).toBeNull()
})

test('the text comes back for the same song with other sounds, and for no other song', async () => {
  const { unmount, wasOpen } = show()
  expect(wasOpen).toBe(false)
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  unmount()

  const again = show(job({ id: 'another', layers: { kick: 'off' }, bpm: 150 }))
  expect(again.wasOpen).toBe(true)
  expect(area('Hook at 0:07')).toHaveValue('bu gece')
  again.unmount()

  show(job({ seed: 8 }))
  expect(area('Hook at 0:07')).toHaveValue('')
})

test('is deleted only after a question', async () => {
  show()
  await userEvent.type(area('Hook at 0:07'), 'bu gece')
  await userEvent.click(screen.getByRole('button', { name: 'Delete text' }))
  expect(area('Hook at 0:07')).toHaveValue('bu gece')
  await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
  expect(area('Hook at 0:07')).toHaveValue('')
  expect(localStorage).toHaveLength(0)
})

test('says when the browser cannot keep the text', async () => {
  show()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  await userEvent.type(area('Hook at 0:07'), 'a')
  expect(screen.getByText('The text could not be stored')).toBeInTheDocument()
  expect(area('Hook at 0:07')).toHaveValue('a')
})

test('ignores what it cannot read', () => {
  localStorage.setItem('usul-beat-lyrics:dark-atmos-draft:7:2min', '{"flow":"normal"')
  show()
  expect(area('Hook at 0:07')).toHaveValue('')
})
