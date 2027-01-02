import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import type { Style } from '../api/beatApi.ts'
import { initialForm, toRequest, type Form } from '../song/form.ts'
import { SongForm } from './SongForm.tsx'

const style = (id: string, name: string, bass: string[]) =>
  ({
    id,
    name,
    tempo: { min: 136, max: 152 },
    mode: 'phrygian',
    layers: [
      { id: 'rhythm', sounds: ['classic', 'bounce'] },
      { id: 'finish', sounds: ['polished'] },
      { id: 'kick', sounds: ['kick-boom'] },
      { id: '808', sounds: bass },
    ],
  }) as unknown as Style
const CATALOG = [style('dark-atmos-draft', 'Dark', ['round', 'gritty']), style('drill-draft', 'Drill', ['gritty'])]

function setUp(changes: Partial<Form> = {}) {
  const onSubmit = vi.fn()
  function Page() {
    const [form, setForm] = useState<Form>({ ...initialForm(CATALOG), ...changes })
    return (
      <SongForm
        catalog={CATALOG}
        lengths={['loop', '2min']}
        form={form}
        refused={[]}
        busy={false}
        onChange={setForm}
        onSubmit={() => onSubmit(toRequest(form))}
      />
    )
  }
  render(<Page />)
  return onSubmit
}
const row = (name: string) => screen.getByRole('button', { name })
const pick = async (from: string, option: RegExp) => {
  await userEvent.click(row(from))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: option }))
}

test('shows every setting with its value, and nothing to choose before a row is opened', () => {
  setUp({ seed: '5' })
  const names = ['Style: Dark', 'Length: 2 min', 'Rhythm: auto', 'Tempo: auto', 'Key: auto', 'Seed: 5', 'Mix: Finished', 'Kick: auto', '808 and bass: auto']
  for (const name of names) expect(row(name)).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('choosing closes the row, and Escape does without a choice', async () => {
  const onSubmit = setUp()
  await userEvent.click(row('Kick: auto'))
  const choices = within(screen.getByRole('dialog', { name: 'Kick' }))
  expect(choices.getByRole('button', { name: 'auto the seed decides' })).toHaveFocus()
  await userEvent.click(choices.getByRole('button', { name: 'Boom' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(row('Kick: Boom')).toHaveFocus()

  await userEvent.click(row('Mix: Finished'))
  await userEvent.keyboard('{Escape}')
  expect(row('Mix: Finished')).toHaveFocus()
  await pick('Rhythm: auto', /^Bounce/)
  await pick('Mix: Finished', /^Plain/)
  await pick('Key: auto', /^F#$/)
  await pick('Length: 2 min', /^Loop/)
  await userEvent.click(row('Make song'))
  expect(onSubmit).toHaveBeenCalledWith({
    styleId: 'dark-atmos-draft',
    length: 'loop',
    key: 'F#',
    layers: { kick: 'kick-boom', rhythm: 'bounce' },
  })
})

test('what somebody has chosen goes back to auto, alone or together', async () => {
  setUp({ seed: '5', key: 'F', layers: { finish: 'polished', kick: 'off', '808': 'gritty' } })
  await userEvent.click(row('Seed: back to auto'))
  expect(row('Seed: auto')).toHaveFocus()
  await userEvent.click(row('Layers: all on auto'))
  for (const name of ['Kick: auto', '808 and bass: auto', 'Key: F', 'Mix: Finished']) expect(row(name)).toBeVisible()
  await userEvent.click(row('Song: all on auto'))
  expect(row('Key: auto')).toBeVisible()
  expect(screen.queryByRole('button', { name: /all on auto/ })).toBeNull()
})

test('another style says which sounds it does not have', async () => {
  setUp({ layers: { finish: 'polished', kick: 'kick-boom', '808': 'round' } })
  await pick('Style: Dark', /^Drill/)
  expect(row('808 and bass: auto')).toBeVisible()
  expect(row('Kick: Boom')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('this style does not have it: 808 and bass: Round')
  await pick('Length: 2 min', /^Loop/)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

test('a wrong tempo is named also when its row is closed, and Enter makes no song', async () => {
  const onSubmit = setUp()
  await userEvent.click(row('Tempo: auto'))
  await userEvent.keyboard('100{Enter}')
  const field = screen.getByRole('textbox', { name: 'Tempo' })
  expect(field).toHaveAccessibleDescription('Enter a whole number from 136 to 152, or nothing.')
  await userEvent.keyboard('{Escape}')
  expect(screen.getByText('Tempo: Enter a whole number from 136 to 152, or nothing.')).toBeVisible()
  expect(row('Make song')).toBeDisabled()
  await userEvent.click(row('Tempo: 100'))
  await userEvent.clear(screen.getByRole('textbox', { name: 'Tempo' }))
  await userEvent.keyboard('140{Enter}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onSubmit).not.toHaveBeenCalled()
  await userEvent.click(row('Make song'))
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ bpm: 140 }))
})
