import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => {
  // The repository .env is shared with Docker Compose. Only the two ports are read here,
  // and nothing from it reaches the browser bundle.
  const env = loadEnv(mode, '..', ['BACKEND_PORT', 'WEB_DEV_PORT'])

  return {
    plugins: [react()],
    // The engine of the editor, see scripts/python-assets.mjs. The page works without it, only the editor does not.
    publicDir: '.engine-assets/public',
    worker: { format: 'es' },
    server: {
      host: '127.0.0.1',
      port: Number(env.WEB_DEV_PORT ?? 15174),
      strictPort: true,
      proxy: {
        '/api': `http://127.0.0.1:${env.BACKEND_PORT ?? 18080}`,
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test-setup.ts',
      include: ['src/**/*.test.{ts,tsx}'],
    },
  }
})
