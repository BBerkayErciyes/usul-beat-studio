import { defineConfig } from '@playwright/test'

const PORT = process.env.DEMO_PORT ?? '15176'
const PATH = '/some/path/'

/** The static demo, without any backend and under a sub path. Needs `npm run build:demo` first. */
export default defineConfig({
  testDir: 'e2e',
  // Each test loads Python, which needs memory.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  outputDir: 'test-results/demo',
  use: { baseURL: `http://127.0.0.1:${PORT}${PATH}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'demo', testMatch: 'demo.spec.ts' },
    // The tests of the full system that need no backend.
    { name: 'shared', testMatch: /(playing|sound|layout)\.spec\.ts/, grepInvert: /in the WAV file|the whole way/ },
  ],
  webServer: {
    command: `node scripts/serve-demo.mjs --port ${PORT} --path ${PATH}`,
    url: `http://127.0.0.1:${PORT}${PATH}`,
    env: { MSYS_NO_PATHCONV: '1' },
  },
})
