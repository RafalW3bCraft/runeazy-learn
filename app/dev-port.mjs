// The app's one address, and the check that keeps a second copy from starting (used by vite.config.ts).
import { connect } from 'node:net'

/** http://localhost:5180, for `pnpm run dev` and `pnpm run preview` alike. */
export const PORT = 5180

/** The port this run will ask for: the one above, unless `--port` was passed on the command line. */
function wantedPort() {
  const args = process.argv
  const at = args.findIndex((a) => a === '--port' || a.startsWith('--port='))
  if (at < 0) return PORT
  const value = args[at].includes('=') ? args[at].split('=')[1] : args[at + 1]
  return Number(value) || PORT
}

/** Whether something already answers on the port. */
function taken(port) {
  return new Promise((resolve) => {
    const socket = connect({ port, host: 'localhost' })
    const done = (answer) => {
      socket.destroy()
      resolve(answer)
    }
    socket.setTimeout(600, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

/**
 * Stops this run, before Vite starts, when a copy is already running. Left to fail on the port by itself,
 * Vite clears its prepared files on the way out (node_modules/.vite/deps), and the copy already running
 * then serves blank pages ("504 Outdated Optimize Dep") until it is restarted.
 */
export async function onlyOneServer() {
  if (process.env.VITEST) return
  // Asked once per run. A running server reads its settings again when they change, and by then the port
  // is taken by the server itself.
  if (globalThis.__onlyOneServerAsked) return
  globalThis.__onlyOneServerAsked = true
  const port = wantedPort()
  if (!(await taken(port))) return
  console.error(`\n  Already running: http://localhost:${port}\n  Use that one, or stop it before starting another.\n`)
  process.exit(1)
}
