import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import type { Rating, Ratings } from '../api/beatApi.ts'
import { ApiError } from '../api/errors.ts'
import { createQueryClient } from '../api/queries.ts'
import { job } from '../test/fixtures.ts'
import { RateSong } from './RateSong.tsx'

const JOB = job({ state: 'COMPLETED' })

function setUp(refuse = false) {
  const stored = new Map<string, boolean>()
  const ratings: Ratings = {
    list: async () => [...stored].map(([jobId, liked]) => ({ jobId, liked }) as Rating),
    rate: async (id, liked) => {
      if (refuse) throw new ApiError(503, { code: 'SERVICE_UNAVAILABLE' })
      if (liked === null) stored.delete(id)
      else stored.set(id, liked)
    },
    exportUrl: '/export',
  }
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RateSong job={JOB} ratings={ratings} />
    </QueryClientProvider>,
  )
  return stored
}
const button = (name: string) => screen.getByRole('button', { name })

test('a thumb is kept, changed and taken back', async () => {
  const stored = setUp()
  await waitFor(() => expect(button('Yes')).toBeEnabled())
  expect(screen.queryByRole('link')).toBeNull()

  await userEvent.click(button('Yes'))
  await waitFor(() => expect(button('Yes')).toHaveAttribute('aria-pressed', 'true'))
  expect(screen.getByRole('link', { name: 'Download all ratings (1)' })).toHaveAttribute('href', '/export')

  await userEvent.click(button('No'))
  await waitFor(() => expect(button('No')).toHaveAttribute('aria-pressed', 'true'))
  expect(stored.get(JOB.id)).toBe(false)

  await userEvent.click(button('No'))
  await waitFor(() => expect(button('No')).toHaveAttribute('aria-pressed', 'false'))
  expect(stored.size).toBe(0)
})

test('a refused thumb is not shown as given', async () => {
  setUp(true)
  await waitFor(() => expect(button('Yes')).toBeEnabled())
  await userEvent.click(button('Yes'))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(button('Yes')).toHaveAttribute('aria-pressed', 'false')
})
