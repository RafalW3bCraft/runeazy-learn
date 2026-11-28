// Every test in the repository, as two projects: the packages and the playground's host (vitest.packages.config.ts),
// and the app on its own host (app/vite.config.ts). Each test file gets one engine host, so they can't share a setup.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Two workers in all (each holds every lesson, about 2 GB), and one run at a time (tests/support/one-run-at-a-time.ts).
  test: { projects: ['./vitest.packages.config.ts', './app/vite.config.ts'], maxWorkers: 2 },
})
