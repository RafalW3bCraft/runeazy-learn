// The playground: a development viewer for the engine and the content (pnpm run playground). It uses only the two
// packages, by name, never the app.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { lessonDataPlugin } from '../packages/learn-content/build/lesson-data.ts'

const pkg = (name: string) => new URL(`../packages/${name}/src`, import.meta.url).pathname

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [react(), lessonDataPlugin()],
  resolve: {
    alias: [
      { find: /^@runeazy\/learn-engine/, replacement: pkg('learn-engine') },
      { find: /^@runeazy\/learn-content/, replacement: pkg('learn-content') },
    ],
  },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  worker: { format: 'es' as const },
  server: { port: 5181, strictPort: true },
  preview: { port: 5181, strictPort: true },
  build: { outDir: new URL('./dist', import.meta.url).pathname, emptyOutDir: true, target: 'es2022' },
})
