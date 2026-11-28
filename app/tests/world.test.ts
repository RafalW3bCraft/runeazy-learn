import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { DISTRICTS, FLOWS, ROUTES, SHORT, districtOf, world } from '../src/lib/world'

/** The world: every topic is a place on exactly one district's platform, and platforms never cover one another. */
describe('the world', () => {
  const map = world()

  it('has a place for every topic, once', () => {
    const placed = DISTRICTS.flatMap((d) => d.topics)
    expect([...placed].sort()).toEqual(lessons.map((l) => l.meta.id).sort())
    expect(new Set(placed).size).toBe(placed.length)
    expect(map.places.length).toBe(lessons.length)
    for (const l of lessons) {
      expect(districtOf(l.meta.id), l.meta.id).toBeDefined()
      expect(SHORT[l.meta.id]?.length ?? 0, `${l.meta.id}: short name`).toBeGreaterThan(2)
      expect(SHORT[l.meta.id].length, `${l.meta.id}: short name fits under its part`).toBeLessThanOrEqual(18)
    }
  })

  it('lays the platforms out apart, with every place on its own platform', () => {
    for (let i = 0; i < map.platforms.length; i++)
      for (let j = i + 1; j < map.platforms.length; j++) {
        const a = map.platforms[i]
        const b = map.platforms[j]
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.z + a.d <= b.z || b.z + b.d <= a.z
        expect(apart, `${a.district.id} and ${b.district.id} overlap`).toBe(true)
      }
    for (const p of map.platforms)
      for (const place of p.places) {
        const [x, , z] = place.node.pos
        expect(x > p.x && x < p.x + p.w && z > p.z && z < p.z + p.d, `${place.id} is off its platform`).toBe(true)
      }
    const spots = map.places.map((p) => p.node.pos.join(','))
    expect(new Set(spots).size, 'two places share a spot').toBe(spots.length)
  })

  it('gives every district a colour of its own and routes requests through real places', () => {
    const tints = DISTRICTS.map((d) => d.tint)
    for (const tint of tints) expect(tint).toMatch(/^#[0-9a-f]{6}$/)
    expect(new Set(tints).size).toBe(tints.length)
    for (const route of ROUTES) {
      expect(route.length).toBeGreaterThan(2)
      expect(new Set(route).size, 'a route visits a place once').toBe(route.length)
      for (const id of route) expect(map.places.some((p) => p.id === id), id).toBe(true)
    }
  })

  it('runs its flows between districts that exist', () => {
    const ids = DISTRICTS.map((d) => d.id)
    for (const [a, b] of FLOWS) {
      expect(ids).toContain(a)
      expect(ids).toContain(b)
    }
    expect(map.flows.length).toBe(FLOWS.length)
  })
})
