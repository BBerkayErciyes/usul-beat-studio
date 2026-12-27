import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => {
  // The repository .env is shared with Docker Compose. Only the two ports are read here,
  // and nothing from it reaches the browser bundle.
  const env = loadEnv(mode, '..', ['BACKEND_PORT', 'WEB_PORT'])

  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: Number(env.WEB_PORT ?? 15173),
      strictPort: true,
      proxy: {
        '/actuator/health': `http://127.0.0.1:${env.BACKEND_PORT ?? 18080}`,
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test-setup.ts',
    },
  }
})
