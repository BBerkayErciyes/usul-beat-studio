import { defineConfig, devices } from '@playwright/test'

const PORT = process.env.DEMO_PORT ?? '15176'
const PATH = '/some/path/'

// The WebKit of Playwright for Windows has no Web Audio, so it can neither render nor play a beat. It runs on Linux
// and macOS only, in CI on Linux.
const HAS_WEBKIT_AUDIO = process.platform !== 'win32'
if (!HAS_WEBKIT_AUDIO && !process.env.TEST_WORKER_INDEX) {
  console.warn('The WebKit projects are left out: Playwright WebKit has no Web Audio on Windows.')
}
const webkit = [
  { name: 'webkit', testMatch: 'demo.spec.ts', grep: /@core/, use: devices['Desktop Safari'] },
  // Firefox cannot pretend to be a phone, so the two phones are Chromium and WebKit.
  { name: 'webkit-phone', testMatch: 'demo.spec.ts', grep: /@phone/, use: devices['iPhone 13'] },
]

/** The static demo, without any backend and under a sub path. Needs `npm run build:demo` first. */
export default defineConfig({
  testDir: 'e2e',
  // Each test loads Python, which needs memory.
  workers: 1,
  // Python renders the audio, which takes a while in a browser.
  timeout: 180_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  outputDir: 'test-results/demo',
  use: { baseURL: `http://127.0.0.1:${PORT}${PATH}`, trace: 'retain-on-failure' },
  // Chromium runs everything. Firefox and WebKit run the core set, which keeps the time of CI short.
  projects: [
    {
      name: 'demo',
      testMatch: 'demo.spec.ts',
      // A microphone that beeps, for the test of the recording.
      use: {
        permissions: ['microphone'],
        launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
      },
    },
    { name: 'phone', testMatch: 'demo.spec.ts', grep: /@phone/, use: devices['Pixel 7'] },
    {
      name: 'firefox',
      testMatch: 'demo.spec.ts',
      grep: /@core/,
      // Chromium without a window is mute, Firefox is not.
      use: { ...devices['Desktop Firefox'], launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } },
    },
    ...(HAS_WEBKIT_AUDIO ? webkit : []),
  ],
  webServer: {
    command: `node scripts/serve-demo.mjs --port ${PORT} --path ${PATH}`,
    url: `http://127.0.0.1:${PORT}${PATH}`,
    env: { MSYS_NO_PATHCONV: '1' },
  },
})
