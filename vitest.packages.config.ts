// The packages' tests: the engine's and the content's own (packages/*/tests) and the repository's (tests/), on the
// playground's host, the same as `pnpm run playground` draws with. The app's tests are their own project
// (app/vite.config.ts), on the app's host; vitest.config.ts runs both.
import { defineConfig } from 'vitest/config'
import { lessonDataPlugin } from './packages/learn-content/build/lesson-data.ts'

const pkg = (name: string) => new URL(`./packages/${name}/src`, import.meta.url).pathname

export default defineConfig({
  plugins: [lessonDataPlugin()],
  resolve: {
    alias: [
      { find: /^@runeazy\/learn-engine/, replacement: pkg('learn-engine') },
      { find: /^@runeazy\/learn-content/, replacement: pkg('learn-content') },
      { find: /^three$/, replacement: new URL('./node_modules/three/src/Three.js', import.meta.url).pathname },
    ],
  },
  worker: { format: 'es' },
  // Each test worker holds every lesson (about 2 GB), so two workers and one run at a time keep a run near 6 GB.
  test: {
    name: 'packages',
    include: ['packages/*/tests/**/*.test.ts', 'tests/**/*.test.ts'],
    testTimeout: process.env.CI ? 60_000 : 5_000,
    setupFiles: ['./tests/support/load-lessons.ts'],
    globalSetup: ['./tests/support/one-run-at-a-time.ts'],
    maxWorkers: 2,
  },
})
