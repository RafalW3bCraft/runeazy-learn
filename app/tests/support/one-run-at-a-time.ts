import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * One test run on this machine at a time. Every worker loads all lessons (about 2 GB each), so two runs at once,
 * from two terminals, worktrees or agents, can use most of the machine's memory and crash it. A second run waits
 * here until the first is done. The lock is a directory (made atomically) holding the owner's process id; a lock
 * whose owner has gone is taken over.
 */
const LOCK = path.join(tmpdir(), 'runeazy-vitest.lock')
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export default async function setup() {
  let told = false
  for (;;) {
    try {
      mkdirSync(LOCK)
      writeFileSync(path.join(LOCK, 'pid'), String(process.pid))
      break
    } catch {
      let owner = 0
      try {
        owner = Number(readFileSync(path.join(LOCK, 'pid'), 'utf8'))
      } catch {}
      // The same run holds it already: this is the second project's setup (the root's vitest.config.ts runs two).
      if (owner === process.pid) return () => {}
      if (owner && !alive(owner)) {
        rmSync(LOCK, { recursive: true, force: true })
        continue
      }
      if (!told) console.log(`Another test run (process ${owner || '?'}) is in progress; waiting for it to finish.`)
      told = true
      await new Promise((r) => setTimeout(r, 2000))
    }
  }
  return () => rmSync(LOCK, { recursive: true, force: true })
}
