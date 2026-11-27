import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain script, without types
import { exportsOf } from '../scripts/sync-exports.mjs'

/** Each package's `exports` lists every module it has, so a new one is importable once published. */
describe('the packages export every module', () => {
  for (const pkg of ['learn-engine', 'learn-content']) {
    it(`${pkg}'s exports are up to date (node scripts/sync-exports.mjs)`, () => {
      const json = JSON.parse(readFileSync(new URL(`../packages/${pkg}/package.json`, import.meta.url), 'utf8'))
      expect(json.exports).toEqual(exportsOf(pkg))
    })
  }
})
