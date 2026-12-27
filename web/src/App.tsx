import { useEffect, useState } from 'react'
import { fetchHealth, type Health } from './health.ts'

type State = { kind: 'loading' } | { kind: 'loaded'; health: Health } | { kind: 'unreachable' }

export function App() {
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    fetchHealth(controller.signal).then(
      (health) => setState({ kind: 'loaded', health }),
      () => {
        if (!controller.signal.aborted) setState({ kind: 'unreachable' })
      },
    )
    return () => controller.abort()
  }, [])

  return (
    <main>
      <h1>usul-beat-studio</h1>
      <h2>Backend health</h2>
      {state.kind === 'loading' && <p role="status">Checking…</p>}
      {state.kind === 'unreachable' && <p role="alert">Backend is not reachable.</p>}
      {state.kind === 'loaded' && (
        <>
          <p role="status">Status: {state.health.status}</p>
          <ul>
            {Object.entries(state.health.components).map(([name, component]) => (
              <li key={name}>
                {name}: {component.status}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  )
}
