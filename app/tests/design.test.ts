import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { formatRoute, parseRoute } from '../src/lib/route'
import { MODEL_HEIGHT } from '@runeazy/learn-engine/models'
import { DEFAULT_NEEDS, DEFAULT_SIZING, PALETTE, SPACING, addPart, designAsText, emptyDesign, estimate, formatBits, formatBytes, formatCount, freePlace, linked, movePart, readDesign, removePart, renamePart, toggleLink, working } from '../src/lib/design'

/** The design canvas: parts and links on a floor, and the arithmetic of the estimate. */
describe('the design canvas', () => {
  it('offers every part the stage can draw, each once, with a plain name', () => {
    expect(new Set(PALETTE.map((p) => p.type)).size).toBe(PALETTE.length)
    expect(PALETTE.map((p) => p.type).sort()).toEqual(Object.keys(MODEL_HEIGHT).sort())
    for (const p of PALETTE) {
      expect(p.name.length, p.type).toBeGreaterThan(1)
      expect(p.about.length, p.type).toBeLessThanOrEqual(60)
      expect(`${p.name} ${p.about}`).not.toMatch(/[—–]/)
    }
  })

  it('puts new parts where there is room, and names a second one apart from the first', () => {
    let d = emptyDesign()
    for (const type of ['server', 'server', 'database', 'cache', 'server'] as const) d = addPart(d, type)
    // Named as the strip names them (DESIGN 17: Users, App server, ...).
    expect(d.parts.map((p) => p.name)).toEqual(['App server', 'App server 2', 'Database', 'Cache', 'App server 3'])
    expect(new Set(d.parts.map((p) => p.id)).size).toBe(5)
    expect([d.parts[0].x, d.parts[0].z]).toEqual([0, 0])
    for (const a of d.parts) for (const b of d.parts) if (a !== b) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)), `${a.id} and ${b.id}`).toBeGreaterThanOrEqual(SPACING * 0.8)
    // Thirty more still find a place of their own.
    for (let i = 0; i < 30; i++) d = addPart(d, 'service')
    expect(new Set(d.parts.map((p) => `${p.x},${p.z}`)).size).toBe(d.parts.length)
    expect(freePlace([], [4.2, -3.1])).toEqual([4, -3])
  })

  it('moves, renames, connects and removes parts', () => {
    let d = addPart(addPart(addPart(emptyDesign(), 'client'), 'server'), 'database')
    d = movePart(d, 'server-1', 3.26, -1.74)
    expect(d.parts[1]).toMatchObject({ x: 3.5, z: -1.5 })
    d = renamePart(d, 'server-1', '  Checkout service  ')
    expect(d.parts[1].name).toBe('Checkout service')
    expect(renamePart(d, 'server-1', '   ').parts[1].name).toBe('App server')
    d = toggleLink(d, 'client-1', 'server-1')
    d = toggleLink(d, 'server-1', 'database-1')
    expect(d.links).toEqual([{ from: 'client-1', to: 'server-1' }, { from: 'server-1', to: 'database-1' }])
    expect(linked(d, 'server-1', 'client-1')).toBe(true)
    // Not to itself, not to something that is not there, and a second time takes it away (from either end).
    expect(toggleLink(d, 'server-1', 'server-1')).toBe(d)
    expect(toggleLink(d, 'server-1', 'nothing')).toBe(d)
    expect(toggleLink(d, 'server-1', 'client-1').links).toEqual([{ from: 'server-1', to: 'database-1' }])
    // A part taken away takes its connections with it.
    const without = removePart(d, 'server-1')
    expect(without.parts.map((p) => p.id)).toEqual(['client-1', 'database-1'])
    expect(without.links).toEqual([])
  })

  it('works the estimate out by plain multiplication', () => {
    const e = estimate(DEFAULT_SIZING)
    expect(e.requestsPerDay).toBe(20_000_000)
    expect(e.average).toBeCloseTo(231.48, 2)
    expect(e.peak).toBeCloseTo(694.44, 2)
    expect(e.peakWrites).toBeCloseTo(69.44, 2)
    expect(e.peakReads + e.peakWrites).toBeCloseTo(e.peak, 6)
    expect(e.readsPerWrite).toBeCloseTo(9, 6)
    expect(e.storedPerDay).toBe(2_000_000_000)
    expect(e.storedInAll).toBe(2_000_000_000 * 365 * 5 * 3)
    expect(e.sentPeak).toBeCloseTo(e.peak * 10_000, 6)
    // Nothing in gives nothing out, never a broken number.
    const none = estimate({ ...DEFAULT_SIZING, dailyUsers: 0, writePercent: Number.NaN, peakFactor: -2 })
    for (const v of Object.values(none)) expect(Number.isNaN(v)).toBe(false)
    expect(none.requestsPerDay).toBe(0)
    expect(none.readsPerWrite).toBe(Infinity)
    expect(estimate({ ...DEFAULT_SIZING, writePercent: 250 }).peakReads).toBe(0)
  })

  it('says sizes the way a person would', () => {
    expect(formatCount(20_000_000)).toBe('20 million')
    expect(formatCount(1_230_000_000)).toBe('1.2 billion')
    expect(formatCount(231.48)).toBe('231')
    expect(formatCount(69.44)).toBe('69')
    expect(formatCount(0.5)).toBe('0.5')
    expect(formatCount(Infinity)).toBe('no limit')
    expect(formatBytes(2_000_000_000)).toBe('2 GB')
    expect(formatBytes(10_950_000_000_000)).toBe('11 TB')
    expect(formatBytes(512)).toBe('512 bytes')
    expect(formatBits(6_944_444)).toBe('56 Mbit/s')
    const lines = working(DEFAULT_SIZING)
    expect(lines.map((l) => l.value)).toEqual(['20 million', '231', '694', '625 reads, 69 writes a second', '2 GB', '11 TB', '56 Mbit/s'])
    for (const l of lines) expect(`${l.name} ${l.value} ${l.how}`).not.toMatch(/NaN|undefined|[—–]/)
    expect(working({ ...DEFAULT_SIZING, writePercent: 0 })[3].how).toBe('Nothing writes')
  })

  it('opens what it saved, and turns away or repairs what it did not', () => {
    let d = addPart(addPart(emptyDesign(), 'client'), 'server')
    d = { ...toggleLink(d, 'client-1', 'server-1'), title: 'Link shortener', functional: ['Shorten a link'], nonFunctional: ['Reads answer within 100 ms'] }
    expect(readDesign(JSON.parse(JSON.stringify(d)))).toEqual(d)
    expect(readDesign(null)).toBeUndefined()
    expect(readDesign('a design')).toBeUndefined()
    expect(readDesign({ title: 'no parts' })).toBeUndefined()
    const repaired = readDesign({
      title: '',
      functional: ['  keep me  ', 7, ''],
      sizing: { dailyUsers: -5, years: 'ten', copies: 2 },
      parts: [{ id: 'a', type: 'server', x: 1.26, z: -2.2, name: 'A' }, { id: 'a', type: 'cache', x: 0, z: 0 }, { id: 'b', type: 'toaster', x: 0, z: 0 }, { id: 'c', type: 'cache', x: 'far', z: 4 }],
      links: [{ from: 'a', to: 'c' }, { from: 'c', to: 'a' }, { from: 'a', to: 'b' }, { from: 'a', to: 'a' }],
    })!
    expect(repaired.title).toBe('Untitled design')
    expect(repaired.functional).toEqual(['keep me'])
    expect(repaired.nonFunctional).toEqual([])
    expect(repaired.sizing).toEqual({ ...DEFAULT_SIZING, copies: 2 })
    expect(repaired.needs).toEqual(DEFAULT_NEEDS)
    expect(repaired.parts).toEqual([{ id: 'a', type: 'server', x: 1.5, z: -2, name: 'A' }, { id: 'c', type: 'cache', x: 0, z: 4, name: 'Cache' }])
    expect(repaired.links).toEqual([{ from: 'a', to: 'c' }])
  })

  it('has an address of its own, apart from every topic', () => {
    expect(parseRoute('/design-canvas')).toEqual({ realm: 'canvas' })
    expect(formatRoute({ realm: 'canvas' })).toBe('/design-canvas')
    expect(lessons.some((l) => l.meta.id === 'canvas')).toBe(false)
  })

  it('writes the design out as text that stands by itself', () => {
    let d = addPart(addPart(emptyDesign(), 'client'), 'server')
    d = { ...renamePart(toggleLink(d, 'client-1', 'server-1'), 'server-1', 'Checkout'), title: 'Shop', functional: ['Buy a thing'] }
    const text = designAsText(d)
    expect(text).toContain('# Shop')
    expect(text).toContain('- Buy a thing')
    expect(text).toContain('## Non-functional requirements\n- (none yet)')
    expect(text).toContain('- Requests a day: 20 million (1 million users × 20 requests each)')
    expect(text).toContain('- Checkout (App server)')
    expect(text).toContain('- Users → Checkout')
    expect(text).toContain('- Reads a second, at peak: 2,000')
    expect(text).toContain('- Database reads a second, at a 90% hit rate: 200')
    expect(text).not.toMatch(/NaN|undefined/)
  })
})
