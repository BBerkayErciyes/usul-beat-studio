import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { en } from '../i18n/en.ts'
import { DrumChoice } from './DrumChoice.tsx'

const STYLES = ['rock', 'funk', 'hiphop']

test('trap drums have no style and name no training data', () => {
  const onChange = vi.fn()
  render(<DrumChoice styles={STYLES} source="trap" style="rock" onChange={onChange} />)
  expect(screen.getByRole('radio', { name: en.drumSources.trap })).toBeChecked()
  expect(screen.queryByRole('radiogroup', { name: en.drumStyle })).toBeNull()
  expect(screen.queryByText(en.drumAttribution)).toBeNull()

  fireEvent.click(screen.getByRole('radio', { name: en.drumSources.learned }))
  expect(onChange).toHaveBeenCalledWith({ drums: 'learned' })
})

test('learned drums offer the styles by name and credit the dataset', () => {
  const onChange = vi.fn()
  render(<DrumChoice styles={STYLES} source="learned" style="funk" onChange={onChange} />)
  expect(screen.getByRole('radio', { name: 'Funk' })).toBeChecked()
  expect(screen.getByText(en.drumAttribution)).toBeInTheDocument()

  fireEvent.click(screen.getByRole('radio', { name: 'Hip-hop' }))
  expect(onChange).toHaveBeenCalledWith({ drumStyle: 'hiphop' })
})
