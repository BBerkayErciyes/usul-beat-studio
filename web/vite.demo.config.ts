import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** The studio as static files that need no server. scripts/demo-assets.mjs fills the public directory first. */
export default defineConfig({
  root: 'demo',
  // Relative addresses, so that it works under any path.
  base: './',
  publicDir: '../.demo-assets',
  plugins: [react()],
  worker: { format: 'es' },
  build: { outDir: '../dist-demo', emptyOutDir: true },
  server: { host: '127.0.0.1', port: 15175, strictPort: true, fs: { allow: ['..'] } },
})
