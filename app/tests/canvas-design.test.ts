import { describe, expect, it } from 'vitest'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { MODEL_FOOTPRINT } from '@runeazy/learn-engine/models'
import { DEFAULT_NEEDS, addPart, designCount, designFromQuery, designFromScene, designLink, emptyDesign, formatWhole, freePlace, needsEstimate, parseBytes, parseCount, parseMs, readDesign, runPlan, simCacheItems, SIM_CACHE, SIM_ITEMS } from '../src/lib/design'

/** The canvas in its frame (DESIGN 17): requirements, the estimates worked out from them, a design from a topic, a link. */
describe('the design canvas, requirements and estimates', () => {
  it('works the estimates out from the requirements (DESIGN 12.4: reads × (1 − hit rate))', () => {
    const lines = needsEstimate(DEFAULT_NEEDS)
    expect(lines.map((l) => [l.name, l.value])).toEqual([
      ['Database reads a second, at a 90% hit rate', '200'],
      ['Database writes a second', '50'],
      ['App servers at the peak', '4'],
      ['Cache memory for the hottest 10% of data', 'about 2 GB'],
    ])
    expect(needsEstimate({ ...DEFAULT_NEEDS, reads: 50_000, dataBytes: 3e12 }).map((l) => l.value)).toEqual(['5,000', '50', '52', 'about 300 GB'])
    for (const l of needsEstimate({ reads: Number.NaN, writes: -1, dataBytes: 0, p99: 0 })) expect(`${l.name} ${l.value} ${l.how}`).not.toMatch(/NaN|undefined|[—–]/)
  })

  it('aims the simulated cache at the items that answer the hit rate, in the control’s steps', () => {
    // The Caching simulation asks for item k in proportion to 1 / (k + 1), over 60 items.
    expect(SIM_ITEMS).toBe(60)
    expect(simCacheItems(0.9)).toBe(40)
    expect(simCacheItems(0)).toBe(0)
    expect(simCacheItems(0.5)).toBe(10)
    expect(simCacheItems(0.99)).toBe(SIM_CACHE.max)
    for (let h = 0; h <= 1; h += 0.05) expect(simCacheItems(h) % SIM_CACHE.step).toBe(0)
    // The control the estimate names is the lesson's own.
    const size = getLesson('caching')!.scene.sim!.controls!.find((c) => c.key === 'cacheSize')!
    expect(size.type === 'slider' && [size.max, size.step]).toEqual([SIM_CACHE.max, SIM_CACHE.step])
  })

  it('reads requirements as people type them, and shows them the same way', () => {
    expect(parseCount('2,000')).toBe(2000)
    expect(parseCount('2k')).toBe(2000)
    expect(parseCount('1.5 million')).toBe(1_500_000)
    expect(parseCount('fast')).toBeUndefined()
    expect(parseBytes('20 GB')).toBe(20e9)
    expect(parseBytes('512mb')).toBe(512e6)
    expect(parseBytes('3')).toBe(3e9)
    expect(parseBytes('20 GiB')).toBeUndefined()
    expect(parseMs('100 ms')).toBe(100)
    expect(parseMs('0.2 s')).toBe(200)
    expect(parseMs('soon')).toBeUndefined()
    expect(formatWhole(2000)).toBe('2,000')
    expect(formatWhole(0.8)).toBe('0.8')
    expect(designCount({ parts: [{} as never], links: [] })).toBe('1 part, 0 links')
  })

  it('starts a design from a topic’s live system: its parts, products, sentences and wires', () => {
    const caching = getLesson('caching')!
    const d = designFromScene(caching.meta.title, caching.scene, { lessonId: 'caching', step: 'sandbox' })
    expect(d.title).toBe('My Caching design')
    expect(d.parts.map((p) => p.name)).toEqual(['Users', 'App Server', 'Cache (Redis)', 'Database'])
    expect(d.parts.find((p) => p.id === 'cache')).toMatchObject({ tech: 'redis', about: 'In-memory store: answers in well under a millisecond, but small.' })
    expect(designCount(d)).toBe('4 parts, 3 links')
    expect(readDesign(JSON.parse(JSON.stringify(d)))).toEqual(d)
    // Every topic gives a design that reads back as it is.
    for (const l of lessons) {
      const made = designFromScene(l.meta.title, l.scene)
      expect(readDesign(JSON.parse(JSON.stringify(made))), l.meta.id).toEqual(made)
    }
  })

  it('draws every part of every topic: each scene names a type the stage has a model for', () => {
    // An unknown type has no footprint, and the stage's label pass throws on every frame: the stage stays empty.
    const known = new Set(Object.keys(MODEL_FOOTPRINT))
    const unknown: string[] = []
    for (const l of lessons)
      for (const [where, scene] of [['scene', l.scene], ['real', l.real?.scene]] as const)
        for (const n of scene?.nodes ?? []) if (!known.has(n.type)) unknown.push(`${l.meta.id} ${where} ${n.id}: ${n.type}`)
    expect(unknown).toEqual([])
  })

  it('puts a part where it is dropped, or where the dashed box shows', () => {
    const d = addPart(emptyDesign(), 'cache', undefined, [3.26, -1.74])
    expect(d.parts[0]).toMatchObject({ x: 3.5, z: -1.5, tech: 'redis', name: 'Cache' })
    // The place for the next part prefers the side nearer the viewer.
    expect(freePlace([{ x: 0, z: 0 }])).toEqual([4, 4])
  })

  it('carries a design in a link and reads it back', () => {
    const caching = getLesson('caching')!
    const d = { ...designFromScene(caching.meta.title, caching.scene), title: 'Shop, with ünïcode' }
    const link = designLink(d, 'https://example.org/app/')
    expect(link.startsWith('https://example.org/app/design-canvas?design=')).toBe(true)
    expect(designFromQuery(new URL(link).search)).toEqual(d)
    expect(designFromQuery('')).toBeUndefined()
    expect(designFromQuery('?design=not-a-design')).toBeUndefined()
  })

  it('runs a design on the topic it came from, set up as the requirements say', () => {
    const topics = lessons.map((l) => ({ id: l.meta.id, scene: l.scene }))
    const caching = getLesson('caching')!
    const d = designFromScene(caching.meta.title, caching.scene, { lessonId: 'caching', step: 'sandbox' })
    expect(runPlan(d, topics)).toEqual({ lessonId: 'caching', set: { cacheSize: 40, rps: 10 } })
    // No topic named: a cache sends it to Caching; nothing on the floor runs nowhere.
    expect(runPlan({ ...d, from: undefined }, topics)?.lessonId).toBe('caching')
    expect(runPlan(emptyDesign(), topics)).toBeUndefined()
  })
})
