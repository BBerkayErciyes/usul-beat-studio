import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'

function respondWith(body: BodyInit, status: number) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { status })),
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('shows the status of the backend and its components', async () => {
  respondWith(JSON.stringify({ status: 'UP', components: { db: { status: 'UP' } } }), 200)
  render(<App />)
  expect(await screen.findByText('Status: UP')).toBeInTheDocument()
  expect(screen.getByText('db: UP')).toBeInTheDocument()
})

test('shows which component is down when the backend answers 503', async () => {
  respondWith(JSON.stringify({ status: 'DOWN', components: { rabbit: { status: 'DOWN' } } }), 503)
  render(<App />)
  expect(await screen.findByText('Status: DOWN')).toBeInTheDocument()
  expect(screen.getByText('rabbit: DOWN')).toBeInTheDocument()
})

test('says so when the backend is not reachable', async () => {
  respondWith('', 502)
  render(<App />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Backend is not reachable.')
})
