import { describe, expect, it } from 'vitest'
import { crowdSize } from '@runeazy/learn-engine/sceneData'
import { lessons } from '@runeazy/learn-content/lessons'
import { snapToStep, trafficPresets } from '../src/lib/controls'

/** The controls of the live system: each names the parts it acts on, and traffic can be set in one tap. */
describe('controls', () => {
  it('snap to their own steps, inside their range', () => {
    const lag = { min: 0, max: 3, step: 0.5 }
    expect(snapToStep(lag, 1.2)).toBe(1)
    expect(snapToStep(lag, 1.3)).toBe(1.5)
    expect(snapToStep(lag, 9)).toBe(3)
    expect(snapToStep(lag, -1)).toBe(0)
    expect(snapToStep({ min: 100, max: 1500, step: 100 }, 449)).toBe(400)
    expect(snapToStep({ min: 0, max: 1, step: 0.1 }, 0.1 + 0.2), 'no floating-point dust').toBe(0.3)
  })

  it.each(lessons.map((l) => [l.meta.id, l] as const))('%s: every control says which parts on the stage it acts on', (_id, l) => {
    const parts = new Map(l.scene.nodes.filter((n) => !n.walkOnly).map((n) => [n.id, n]))
    for (const control of l.scene.sim?.controls ?? []) {
      expect(control.target?.length ?? 0, `${control.key}: target`).toBeGreaterThan(0)
      for (const id of control.target ?? []) expect(parts.has(id), `${control.key} acts on "${id}"`).toBe(true)
    }
  })

  it.each(lessons.map((l) => [l.meta.id, l] as const))('%s: traffic presets are real settings, in rising order', (_id, l) => {
    const presets = trafficPresets(l.scene.sim)
    const traffic = l.scene.sim?.controls?.find((c) => c.key === 'rps')
    if (!traffic) return expect(presets).toBeNull()
    expect(presets, 'a topic with a traffic slider has presets').not.toBeNull()
    const { control, levels } = presets!
    expect(levels.map((x) => x.name)).toEqual(['Quiet', 'Busy', 'Rush hour'])
    const [quiet, busy, rush] = levels.map((x) => x.value)
    expect(quiet).toBe(control.min)
    expect(rush).toBe(control.max)
    // Busy is where the slider starts (03: Busy on at the default), unless it starts at its least.
    if (control.default > control.min) expect(busy, 'Busy is where the slider starts').toBe(control.default)
    else expect(busy, 'Busy is above where the slider starts').toBeGreaterThan(control.default)
    expect(busy).toBeLessThanOrEqual(rush)
    for (const value of [quiet, busy, rush]) expect(snapToStep(control, value), 'on one of the slider\'s steps').toBe(value)
    // Quiet is one customer, Rush hour a crowd (see crowdSize).
    const client = l.scene.nodes.find((n) => n.type === 'client' && !n.walkOnly && n.tech !== 'curl' && n.tech !== 'pythonbot')
    if (client && busy < rush) {
      expect(crowdSize(l.scene.sim, { rps: quiet }, client)).toBe(0)
      expect(crowdSize(l.scene.sim, { rps: rush }, client)).toBe(5)
    }
  })
})
