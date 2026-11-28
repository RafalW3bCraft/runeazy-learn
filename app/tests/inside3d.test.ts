import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { placeItems, planInside, stepScript } from '../src/lib/inside3d'

/**
 * The 3D Inside board: platforms never cover one another, every block stands on its own platform at every
 * step, and each step's scene plays in order (pointer, then what leaves, then what moves, then what is new).
 */
const views = lessons.flatMap((l) => (l.inside ?? []).map((v) => [`${l.meta.id}/${v.id}`, v] as const))

describe.each(views)('inside 3D: %s', (_id, view) => {
  const zones = planInside(view)

  it('lays the platforms out apart from one another', () => {
    for (let i = 0; i < zones.length; i++)
      for (let j = i + 1; j < zones.length; j++) {
        const a = zones[i]
        const b = zones[j]
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.z + a.d <= b.z || b.z + b.d <= a.z
        expect(apart, `${a.box.id} and ${b.box.id} overlap`).toBe(true)
      }
  })

  it('keeps every block on its own platform, and two blocks never in one place', () => {
    view.steps.forEach((step, at) => {
      const placed = placeItems(view, at, zones)
      for (const p of placed) {
        const zone = zones.find((z) => z.box.id === p.box)!
        const [x, , z] = p.pos
        expect(x > zone.x && x < zone.x + zone.w && z > zone.z && z < zone.z + zone.d, `step "${step.title}": ${p.key} is off its platform`).toBe(true)
      }
      for (let i = 0; i < placed.length; i++)
        for (let j = i + 1; j < placed.length; j++) {
          const a = placed[i].pos
          const b = placed[j].pos
          expect(Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.6, `step "${step.title}": ${placed[i].key} and ${placed[j].key} stand in one place`).toBe(true)
        }
    })
  })

  it('plays each step in order, in a few seconds', () => {
    view.steps.forEach((_step, at) => {
      const placed = placeItems(view, at, zones)
      const script = stepScript(view, at, zones, placed)
      expect(script.pointer.length).toBeLessThanOrEqual(6)
      for (const d of script.delay.values()) expect(d).toBeGreaterThanOrEqual(0)
      for (const p of placed) if (p.item.state === 'gone') expect(script.delay.get(p.key)!).toBeLessThanOrEqual(script.change)
      expect(script.total).toBeLessThan(8)
    })
  })
})
