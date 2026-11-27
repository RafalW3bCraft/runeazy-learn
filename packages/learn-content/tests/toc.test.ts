import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { getLesson } from '@runeazy/learn-content/lessons'

/**
 * The tables of contents of every product (packages/learn-content/src/content/toc/<id>.json): Tools (use), Internals (inside) and Build a
 * cloud (cloud), each a list of modules with their topics, specific to its place. Checked for shape, size and wording.
 */
const DIR = 'packages/learn-content/src/content/toc'
type Item = string | { name: string; about: string }
type Place = { for: string; modules: { name: string; about: string; items: Item[] }[] }
const files = readdirSync(DIR).filter((f) => f.endsWith('.json'))

describe('tables of contents', () => {
  it('there are some', () => expect(files.length).toBeGreaterThan(0))
  for (const f of files) {
    it(f, () => {
      const toc = JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as { id: string; use: Place; inside?: Place; cloud?: Place }
      expect(toc.id, f).toBe(f.replace(/\.json$/, ''))
      expect(toc.use, `${f}: use`).toBeTruthy()
      const problems: string[] = []
      for (const [key, place] of Object.entries({ use: toc.use, inside: toc.inside, cloud: toc.cloud })) {
        if (!place) continue
        if (!place.for || place.for.length > 70) problems.push(`${key}: "for" missing or over 70 characters`)
        if (place.modules.length < 2 || place.modules.length > 6) problems.push(`${key}: ${place.modules.length} modules (2 to 6)`)
        const seen = new Set<string>()
        for (const m of place.modules) {
          if (!m.name || m.name.length > 40) problems.push(`${key}: module "${m.name}" name missing or over 40`)
          if (!m.about || m.about.length > 70) problems.push(`${key}: module "${m.name}" about missing or over 70`)
          if (m.items.length < 2 || m.items.length > 7) problems.push(`${key}: module "${m.name}" has ${m.items.length} topics (2 to 7)`)
          for (const i of m.items) {
            if (typeof i === 'string') {
              if (!getLesson(i)) problems.push(`${key}: "${i}" is not a built topic`)
              continue
            }
            if (!i.name || i.name.length > 50) problems.push(`${key}: topic "${i.name}" name missing or over 50`)
            if (!i.about || i.about.length > 80) problems.push(`${key}: topic "${i.name}" about missing or over 80`)
            if (seen.has(i.name)) problems.push(`${key}: topic "${i.name}" twice`)
            seen.add(i.name)
            if (/[—–]/.test(i.name + i.about)) problems.push(`${key}: "${i.name}" has a dash`)
          }
          if (/[—–]/.test(m.name + m.about)) problems.push(`${key}: module "${m.name}" has a dash`)
        }
      }
      expect(problems, f).toEqual([])
    })
  }
})
