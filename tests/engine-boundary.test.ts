import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The engine (packages/learn-engine) and the content (packages/learn-content) stand on their own, apart from the app
 * around them (app/): the engine imports only the engine, and the content only the content and the engine. Never the
 * app, so either can be built, tested and reused without it. An import by package name counts as much as a relative one.
 *
 * The imports that still cross the line are listed in engine-boundary.baseline.json, and the list may only shrink: a new
 * crossing fails, and so does a listed one that is gone (take it off the list).
 */
const root = path.resolve(__dirname, '..')
const ENGINE = 'packages/learn-engine/src'
const CONTENT = 'packages/learn-content'
// A package's own tests count as the package: they too run without the app.
const AREAS = {
  engine: { dirs: [ENGINE, 'packages/learn-engine/tests'], may: ['packages/learn-engine'] },
  content: { dirs: [`${CONTENT}/src`, `${CONTENT}/build`, `${CONTENT}/tests`], may: [CONTENT, ENGINE] },
  // The playground shows the engine and the content on their own: it may use them, never the app.
  playground: { dirs: ['playground'], may: ['playground', 'packages/learn-engine', CONTENT] },
}
const IMPORT = /(?:\bfrom|\bimport\(|\bimport|\bnew URL\()\s*['"]([^'"]+)['"]/g

/** Where an import points in the repository: a relative path, one of our packages, or the app's `@/`. Null: outside. */
function where(file: string, spec: string): string | null {
  if (spec.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec))
  if (spec.startsWith('@runeazy/learn-engine')) return ENGINE + spec.slice('@runeazy/learn-engine'.length)
  if (spec.startsWith('@runeazy/learn-content')) return `${CONTENT}/src` + spec.slice('@runeazy/learn-content'.length)
  if (spec.startsWith('@/')) return `app/src/${spec.slice(2)}`
  return null
}

function files(dir: string): string[] {
  return readdirSync(path.join(root, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`
    if (statSync(path.join(root, rel)).isDirectory()) return files(rel)
    if (name === 'node_modules' || name === 'dist') return []
    return /\.(ts|tsx)$/.test(name) ? [rel] : []
  })
}

/** Every import from an area to outside it, as "file -> target" (target without its extension). */
function crossings(area: keyof typeof AREAS): string[] {
  const { dirs, may } = AREAS[area]
  const found = new Set<string>()
  for (const file of dirs.flatMap(files)) {
    for (const [, spec] of readFileSync(path.join(root, file), 'utf8').matchAll(IMPORT)) {
      const at = where(file, spec)
      if (at === null) continue
      const target = at.replace(/\.(ts|tsx)$/, '')
      if (!may.some((dir) => target === dir || target.startsWith(`${dir}/`))) found.add(`${file} -> ${target}`)
    }
  }
  return [...found].sort()
}

const baseline: Record<string, string[]> = JSON.parse(readFileSync(path.join(__dirname, 'engine-boundary.baseline.json'), 'utf8'))

describe('the engine and the content stand apart from the app', () => {
  for (const area of Object.keys(AREAS) as (keyof typeof AREAS)[]) {
    it(`the ${area} adds no import from the app`, () => {
      const known = new Set(baseline[area] ?? [])
      expect(crossings(area).filter((c) => !known.has(c))).toEqual([])
    })
    it(`the ${area}'s baseline lists only crossings that still exist`, () => {
      const now = new Set(crossings(area))
      expect((baseline[area] ?? []).filter((c) => !now.has(c))).toEqual([])
    })
  }
})
