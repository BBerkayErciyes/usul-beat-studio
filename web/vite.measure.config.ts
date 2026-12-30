import { defineConfig } from 'vite'

/** The page that measures the playback of the full editor, see docs/validation/editor-playback.md. Not a part of the studio. */
export default defineConfig({
  root: 'measure',
  base: './',
  publicDir: '../.engine-assets/public',
  worker: { format: 'es' },
  build: { outDir: '../dist-measure', emptyOutDir: true },
})
