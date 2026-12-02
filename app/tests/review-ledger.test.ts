import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { SUBJECTS } from '../src/lib/explore'
import ledger from '../../packages/learn-content/review/ledger.json'

/** The eight Learn subjects the content review covers; Tools, Internals and Build a cloud are separate catalogues. */
const SCOPE = ['system-design', 'networking', 'distributed', 'parallel', 'cloud-computing', 'cloud-infra', 'ai', 'ai-infra']
const STATUSES = ['pending', 'reviewed', 'corrected', 'verified']
const VERDICTS = /^(supported|partly|unsupported|corrected|unverified)/

type Entry = (typeof ledger.lessons)[keyof typeof ledger.lessons] & { status: string; activities: Record<string, string>; claims: { source: { url: string }; verdict: string; verifiedOn: string }[] }
const lessons = ledger.lessons as unknown as Record<string, Entry>

function inventory() {
  const ready = new Map<string, string[]>()
  const coming: string[] = []
  for (const id of SCOPE) {
    const subject = SUBJECTS.find((s) => s.id === id)!
    for (const level of subject.levels) for (const item of level.items) {
      if (typeof item === 'string' && getLesson(item)) ready.set(item, [...(ready.get(item) ?? []), `${id} / ${level.name}`])
      else if (typeof item !== 'string' && !item.product) coming.push(item.name)
    }
  }
  return { ready, coming }
}

describe('content review ledger', () => {
  it('lists every ready lesson of the eight subjects, and only those, with its placements', () => {
    const { ready } = inventory()
    expect(Object.keys(lessons).sort()).toEqual([...ready.keys()].sort())
    for (const [id, places] of ready) expect(lessons[id].placements.slice().sort(), id).toEqual(places.slice().sort())
  })

  it('lists every topic still to be written', () => {
    expect((ledger.coming as { title: string }[]).map((c) => c.title).sort()).toEqual(inventory().coming.sort())
  })

  it('uses known statuses, and calls a lesson verified only when every activity is verified against a source', () => {
    for (const [id, entry] of Object.entries(lessons)) {
      expect(STATUSES, id).toContain(entry.status)
      for (const state of Object.values(entry.activities)) expect(STATUSES, id).toContain(state)
      for (const c of entry.claims) {
        expect(c.verdict, id).toMatch(VERDICTS)
        expect(c.verifiedOn, id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      }
      if (entry.status === 'verified') {
        expect(Object.values(entry.activities).every((a) => a === 'verified'), `${id}: every activity verified`).toBe(true)
        expect(entry.claims.some((c) => c.source.url.startsWith('https://') && /^supported/.test(c.verdict)), `${id}: a supported, sourced claim`).toBe(true)
        expect(entry.claims.every((c) => !/^(unverified|unsupported)$/.test(c.verdict)), `${id}: no open claim`).toBe(true)
      }
      if (entry.status === 'corrected') expect(entry.changes.length, `${id}: what was corrected`).toBeGreaterThan(0)
    }
  })
})
