import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { SUBJECTS } from '../src/lib/explore'

/** Learn by topic (src/lib/explore.ts): every subject is a map whose built items open real topics. */
describe('subjects', () => {
  it('have unique ids and at least two levels each', () => {
    expect(new Set(SUBJECTS.map((s) => s.id)).size).toBe(SUBJECTS.length)
    for (const s of SUBJECTS) expect(s.levels.length, s.id).toBeGreaterThanOrEqual(2)
  })
  it('link only to topics that exist; anything not built is written as coming', () => {
    const bad = SUBJECTS.flatMap((s) => s.levels.flatMap((l) => l.items.filter((i) => typeof i === 'string' && !getLesson(i)).map((i) => `${s.id}: ${i}`)))
    expect(bad).toEqual([])
  })
  it('include the three clouds and Cloud and AI', () => {
    expect(SUBJECTS.filter((s) => s.kind === 'Cloud and AI').map((s) => s.id)).toEqual(['cloud-computing', 'cloud-infra', 'aws', 'gcp', 'azure', 'ai', 'ai-infra'])
  })
})

describe('the Open Source Shelf', () => {
  it('holds only open-source projects, from a chip to a whole cloud', async () => {
    const { SHELF, SHELF_LAYERS, SHELF_START } = await import('../src/lib/shelf')
    expect(SHELF.filter((p) => p.host === 'no').map((p) => p.name)).toEqual([])
    expect(SHELF.filter((p) => /BSL|SSPL|Proprietary|archived/i.test(p.licence) && !/AGPL|Apache|MIT|BSD|GPL|MPL/.test(p.licence)).map((p) => p.name)).toEqual([])
    for (const [id] of SHELF_LAYERS) expect(SHELF.some((p) => p.layer === id), id).toBe(true)
    for (const name of SHELF_START) expect(SHELF.some((p) => p.name === name), name).toBe(true)
  })
})

describe('tools are taught twice', () => {
  it('every tool has a Use it track and an Inside it track, each saying who it is for', () => {
    const tools = SUBJECTS.filter((s) => ['Build first', 'DevOps and platform', 'Deeper internals', 'AI tools'].includes(s.kind))
    expect(tools.length).toBeGreaterThanOrEqual(30)
    for (const t of tools) {
      expect(t.levels.some((l) => l.track === 'use'), `${t.id} use`).toBe(true)
      expect(t.levels.some((l) => l.track === 'inside'), `${t.id} inside`).toBe(true)
      expect(t.useFor && t.insideFor, t.id).toBeTruthy()
    }
  })
  it('the three clouds are Use it only: their internals are not public', () => {
    for (const id of ['aws', 'gcp', 'azure']) {
      const s = SUBJECTS.find((x) => x.id === id)!
      expect(s.levels.every((l) => l.track === 'use'), id).toBe(true)
    }
  })
})

describe('three places for software', () => {
  it('keeps a unique catalogue entry and a Tools track for every product', async () => {
    const { SOFTWARE } = await import('../src/lib/software')
    const { PRODUCT_IDS } = await import('../src/ui/explore/homeView')
    expect(new Set(SOFTWARE.map((s) => s.id)).size).toBe(SOFTWARE.length)
    expect(new Set(SOFTWARE.map((s) => s.name)).size).toBe(SOFTWARE.length)
    for (const id of PRODUCT_IDS) expect(SOFTWARE.some((s) => s.id === id), id).toBe(true)
    for (const s of SOFTWARE) expect(s.page.levels.some((l) => l.track === 'use'), s.id).toBe(true)
    // The clouds have no Inside it; Build a cloud is written for four so far.
    const cloud = SOFTWARE.filter((s) => s.page.levels.some((l) => l.track === 'cloud')).map((s) => s.id)
    expect(cloud).toEqual(expect.arrayContaining(['kafka', 'kubernetes', 'postgresql', 'redis']))
    // The proprietary clouds have no Build a cloud track of their own.
    for (const id of ['aws', 'gcp', 'azure']) expect(cloud, id).not.toContain(id)
  })
})

describe('Build a cloud from scratch', () => {
  it('has ten levels, links only real topics, and its managed services open real Make it cloud tracks', async () => {
    const { BUILD_CLOUD } = await import('../src/lib/buildCloud')
    const { SOFTWARE } = await import('../src/lib/software')
    expect(BUILD_CLOUD.levels.length).toBe(10)
    const items = BUILD_CLOUD.levels.flatMap((l) => l.items)
    expect(items.filter((i) => typeof i === 'string' && !getLesson(i))).toEqual([])
    for (const i of items) if (typeof i !== 'string' && i.product) expect(SOFTWARE.find((s) => s.id === i.product)?.page.levels.some((l) => l.track === 'cloud'), i.product).toBe(true)
  })
})
