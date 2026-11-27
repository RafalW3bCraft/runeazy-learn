#!/usr/bin/env node
// Writes each package's `exports`: one entry per module under src/ (and build/), named as the code imports it,
// without the extension (`@runeazy/learn-engine/sim/engine` → `./src/sim/engine.ts`), style sheets with theirs, and
// the content's lesson data by file.
// Run it after adding, moving or removing a module; `--check` fails when a package's map is out of date (CI, tests).
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const PACKAGES = { 'learn-engine': ['src'], 'learn-content': ['src', 'build'] }

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

/** The export map a package should have: modules by name, style sheets by file. Tests are not exported. */
export function exportsOf(pkg) {
  const base = path.join(root, 'packages', pkg)
  const map = {}
  for (const top of PACKAGES[pkg]) {
    for (const file of walk(path.join(base, top)).sort()) {
      const rel = path.relative(base, file).split(path.sep).join('/')
      if (/\.test\.tsx?$|\.d\.ts$/.test(rel)) continue
      const sub = top === 'src' ? rel.slice('src/'.length) : rel
      if (/\.(ts|tsx)$/.test(rel)) {
        const name = sub.replace(/\.(ts|tsx)$/, '')
        map[`./${name}`] = `./${rel}`
        // A folder's index is also the folder (`@runeazy/learn-content/lessons`).
        if (name.endsWith('/index')) map[`./${name.slice(0, -'/index'.length)}`] = `./${rel}`
      } else if (/\.css$/.test(rel)) map[`./${sub}`] = `./${rel}`
    }
  }
  // The lessons' data, by file: `@runeazy/learn-content/lessons/roadmaps.json`.
  if (pkg === 'learn-content') {
    map['./lessons/*'] = './src/lessons/*'
    map['./content/*'] = './src/content/*'
  }
  map['./package.json'] = './package.json'
  return map
}

/** Writes the maps, or with `--check` lists the packages whose map is out of date and fails. */
function main(check) {
  const stale = []
  for (const pkg of Object.keys(PACKAGES)) {
    const file = path.join(root, 'packages', pkg, 'package.json')
    const json = JSON.parse(readFileSync(file, 'utf8'))
    const want = exportsOf(pkg)
    if (JSON.stringify(json.exports) === JSON.stringify(want)) continue
    if (check) stale.push(pkg)
    else writeFileSync(file, `${JSON.stringify({ ...json, exports: want }, null, 2)}\n`)
  }
  if (stale.length) {
    console.error(`Out of date exports in: ${stale.join(', ')}. Run \`node scripts/sync-exports.mjs\`.`)
    process.exit(1)
  }
}

// Run as a script, not when the test imports it.
if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.includes('--check'))
