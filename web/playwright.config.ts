import { defineConfig } from '@playwright/test'

/** e2e/run.py starts the containers and sets STUDIO_URL. */
export default defineConfig({
  testDir: 'e2e',
  // The tests share one worker and one backend, and one of them stops the backend.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL: process.env.STUDIO_URL ?? 'http://127.0.0.1:15173',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'studio', testMatch: /(studio|layout|edit|playing|sound|kits)\.spec\.ts/ },
    { name: 'screenshots', testMatch: 'screenshots.spec.ts' },
  ],
})
