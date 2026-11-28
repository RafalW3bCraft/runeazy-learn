import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { lessonDataPlugin } from '../packages/learn-content/build/lesson-data.ts'
import { slimIconsPlugin } from './build/slim-icons.ts'
import { onlyOneServer, PORT } from './dev-port.mjs'

export default defineConfig(async ({ command, mode, isPreview }) => {
  // One address, always: http://localhost:5180. A second copy stops here with a plain message.
  if (command === 'serve' && !isPreview && mode !== 'test') await onlyOneServer()
  return {
    plugins: [react(), tailwindcss(), lessonDataPlugin(), slimIconsPlugin()],
    optimizeDeps: { exclude: ['@electric-sql/pglite'] },
    build: {
      target: 'es2022',
      manifest: true,
      // Three has circular module dependencies; preserve their initialization order across chunks.
      rolldownOptions: { output: { strictExecutionOrder: true, codeSplitting: { groups: [
        { name: 'three', test: /node_modules[\/]three[\/]src[\/]/, maxSize: 400_000, entriesAware: true, priority: 20 },
        { name: 'editor', test: /node_modules[\/](?:@codemirror|@lezer|@uiw)[\/]/, maxSize: 400_000, entriesAware: true, priority: 10 },
      ] } } },
    },
    // Source modules let the bundler tree-shake and split Three's monolithic renderer build.
    resolve: { alias: [{ find: /^@\//, replacement: new URL('./src/', import.meta.url).pathname }, { find: /^@runeazy\/learn-engine/, replacement: new URL('../packages/learn-engine/src', import.meta.url).pathname }, { find: /^@runeazy\/learn-content/, replacement: new URL('../packages/learn-content/src', import.meta.url).pathname }, { find: /^three$/, replacement: new URL('./node_modules/three/src/Three.js', import.meta.url).pathname }] },
    // Each test worker holds every lesson (about 2 GB), so two workers and one run at a time keep a run near 6 GB.
    // CI runners are slower than a laptop: the bulk checks (every address, every logo, a thousand visitors) need more than 5 s there.
    test: { name: 'app', testTimeout: process.env.CI ? 60_000 : 5_000, setupFiles: ['./tests/support/load-lessons.ts'], globalSetup: ['./tests/support/one-run-at-a-time.ts'], maxWorkers: 2, exclude: ['**/node_modules/**', '**/dist/**'] },
    // The simulation and the code-lab test runner each run in a module Web Worker.
    worker: { format: 'es' as const },
    // If the port is taken the server stops with an error instead of quietly moving to another one.
    server: { port: PORT, strictPort: true },
    preview: { port: PORT, strictPort: true },
  }
})
