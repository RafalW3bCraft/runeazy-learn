import { describe, expect, it } from 'vitest'
import { getTech } from '@runeazy/learn-engine/tech'
import { lessons } from '@runeazy/learn-content/lessons'
import { REAL_SHORT, companies, companyOf, realSystem, realSystems, realWorld, sameCompany } from '../src/lib/realWorld'
import { formatRoute, parseRoute } from '../src/lib/route'

/** The real world: every topic's real system as a place, on the platform of the company that built it. */
describe('the real world', () => {
  const systems = realSystems()
  const map = realWorld()

  it('has a place for every real system, each with a short name of its own', () => {
    const withReal = lessons.filter((l) => l.real)
    expect(systems.length).toBe(withReal.length)
    expect(map.places.length).toBe(systems.length)
    for (const s of systems) {
      expect(REAL_SHORT[s.id], `${s.id} has no short name`).toBeDefined()
      expect(s.short.length, s.id).toBeLessThanOrEqual(16)
      expect(s.headline.length, s.id).toBeGreaterThan(20)
      expect(s.asOf, s.id).toMatch(/^\d{4}$/)
    }
    // No short name is left over from a topic that no longer exists.
    for (const id of Object.keys(REAL_SHORT)) expect(realSystem(id), id).toBeDefined()
  })

  it('puts every system on exactly one company, under one name however the case writes it', () => {
    const all = companies()
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
    const placed = all.flatMap((c) => c.topics)
    expect(placed.length).toBe(systems.length)
    expect(new Set(placed).size).toBe(systems.length)
    for (const c of all) expect(c.about).toBe(c.topics.length === 1 ? '1 system' : `${c.topics.length} systems`)
    // Facebook and Meta are one company, and so are Amazon and Amazon Web Services. The design names the first one
    // Facebook ("More from Facebook", DESIGN.md 4 and screen 16): changed on purpose from Meta.
    expect(companyOf('caching')?.name).toBe('Facebook')
    expect(companyOf('storage-engines')?.name).toBe('Facebook')
    expect(companyOf('multi-region')?.name).toBe('Amazon')
    expect(companyOf('cap-theorem')?.name).toBe('Amazon')
    // The companies with the most systems come first.
    all.forEach((c, i) => i && expect(c.topics.length).toBeLessThanOrEqual(all[i - 1].topics.length))
  })

  it('lays the companies out without one platform on another', () => {
    for (const a of map.platforms)
      for (const b of map.platforms) {
        if (a === b) continue
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.z + a.d <= b.z || b.z + b.d <= a.z
        expect(apart, `${a.district.name} and ${b.district.name}`).toBe(true)
      }
    for (const p of map.platforms)
      for (const place of p.places) {
        const [x, , z] = place.node.pos
        expect(x > p.x && x < p.x + p.w && z > p.z && z < p.z + p.d, place.id).toBe(true)
        // A logo on a part is one the stage can draw.
        if (place.node.tech) expect(getTech(place.node.tech), `${place.id}: ${place.node.tech}`).toBeDefined()
      }
  })

  it('knows the other systems of the same company', () => {
    expect(sameCompany('cdn').map((s) => s.id).sort()).toEqual(['capacity-autoscaling', 'chaos-engineering', 'circuit-breakers-bulkheads', 'distributed-cache', 'outbox-cdc'])
    expect(sameCompany('dns').map((s) => s.id)).toEqual(['incidents-postmortems', 'edge-compute', 'design-flash-sale', 'mtu-loss-latency'])
    expect(sameCompany('no-such-topic')).toEqual([])
  })

  it('has an address of its own, apart from every topic', () => {
    expect(parseRoute('/real-systems')).toEqual({ realm: 'real' })
    expect(formatRoute({ realm: 'real' })).toBe('/real-systems')
    expect(formatRoute({})).toBe('/learn')
    // A topic's own Real world step keeps its address.
    expect(parseRoute('/learn/topic/cdn/real')).toMatchObject({ lessonId: 'cdn', path: 'real' })
    expect(lessons.some((l) => l.meta.id === 'real')).toBe(false)
  })
})
