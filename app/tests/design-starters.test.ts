import { describe, expect, it } from 'vitest'
import { addStarter, emptyDesign, PALETTE, STARTERS } from '../src/lib/design'

describe('design canvas starters', () => {
  it('every starter uses parts from the strip and links parts it has', () => {
    const kinds = new Set(PALETTE.map((p) => p.type))
    for (const s of STARTERS) {
      for (const p of s.parts) expect(kinds.has(p.type)).toBe(true)
      for (const [a, b] of s.links) {
        expect(s.parts[a]).toBeDefined()
        expect(s.parts[b]).toBeDefined()
      }
    }
  })

  it('lays a starter onto an empty design, linked, with no two parts in one place', () => {
    for (const s of STARTERS) {
      const d = addStarter(emptyDesign(), s)
      expect(d.parts).toHaveLength(s.parts.length)
      expect(d.links).toHaveLength(s.links.length)
      const places = new Set(d.parts.map((p) => `${p.x},${p.z}`))
      expect(places.size).toBe(d.parts.length)
    }
  })
})

describe('design canvas practice steps', () => {
  it('walks features, draw, link, talk in order', async () => {
    const { practiceStep } = await import('../src/lib/design')
    const base = emptyDesign()
    expect(practiceStep(base)).toBe('features')
    const feat = { ...base, functional: ['A user can post'] }
    expect(practiceStep(feat)).toBe('draw')
    const drawn = addStarter(feat, STARTERS[0])
    expect(practiceStep({ ...drawn, links: [] })).toBe('link')
    expect(practiceStep(drawn)).toBe('talk')
  })
})
