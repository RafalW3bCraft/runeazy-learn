import { describe, expect, it } from 'vitest'
import { getTech } from '@runeazy/learn-engine/tech'
import { lessons } from '@runeazy/learn-content/lessons'
import { visibleAt } from '@runeazy/learn-engine/lib/walkthrough'

/**
 * The Real world step plays a real company's system on the 3D stage. Each one has its own small scene and one
 * example, and must be as playable as the classroom examples: parts exist and are on stage before they are
 * used, messages follow real connections, and the text stays short.
 */
const KINDS = ['request', 'response', 'retry', 'error', 'internal']

describe.each(lessons.map((l) => [l.meta.id, l] as const))('real world: %s', (_id, lesson) => {
  const real = lesson.real!
  const scene = real?.scene ?? { nodes: [], edges: [] }
  const walk = real?.walk
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]))
  const connected = (a: string, b: string) => scene.edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a))

  it('draws the real system as a small scene of named parts', () => {
    expect(real?.scene, 'realworld.json: scene').toBeDefined()
    expect(scene.nodes.length).toBeGreaterThanOrEqual(3)
    expect(scene.nodes.length).toBeLessThanOrEqual(9)
    expect(nodes.size, 'duplicate part ids').toBe(scene.nodes.length)
    for (const n of scene.nodes) {
      expect(n.label, `label on ${n.id}`).toBeTruthy()
      expect(n.label!.length, `label on ${n.id} is short`).toBeLessThanOrEqual(24)
      expect(n.info?.length ?? 0, `info on ${n.id}`).toBeGreaterThan(30)
      if (n.tech) expect(getTech(n.tech), `tech "${n.tech}" on ${n.id}`).toBeDefined()
      expect(n.pos[1], `${n.id} stands on the floor`).toBe(0)
      expect(Math.abs(n.pos[0]) <= 9 && Math.abs(n.pos[2]) <= 6, `${n.id} is on the stage`).toBe(true)
      // Labels sit above the parts: closer than this and they overlap.
      for (const m of scene.nodes) {
        if (m.id !== n.id) expect(Math.hypot(m.pos[0] - n.pos[0], m.pos[2] - n.pos[2]), `${n.id} and ${m.id} are too close`).toBeGreaterThanOrEqual(2.6)
      }
    }
    for (const [a, b] of scene.edges) expect(nodes.has(a) && nodes.has(b), `connection ${a}-${b}`).toBe(true)
  })

  it('plays how it works in 5 to 7 short steps', () => {
    expect(walk, 'realworld.json: walk').toBeDefined()
    if (!walk) return
    expect(walk.title.length).toBeGreaterThan(8)
    expect(walk.title.length, 'title fits the panel head').toBeLessThanOrEqual(48)
    expect(walk.summary.length).toBeGreaterThan(30)
    expect(walk.steps.length).toBeGreaterThanOrEqual(5)
    expect(walk.steps.length).toBeLessThanOrEqual(7)
    expect(walk.steps[0].show?.length ?? 0, 'the first step must put parts on stage').toBeGreaterThan(0)
    // By the end every part of the scene has appeared.
    expect(new Set(visibleAt(walk, walk.steps.length - 1)).size, 'parts that never appear').toBe(scene.nodes.length)
    expect(walk.steps.filter((s) => s.facts?.length).length, 'steps with real figures').toBeGreaterThanOrEqual(3)
    expect(walk.steps.filter((s) => s.callouts).length, 'steps with a callout').toBeGreaterThanOrEqual(3)
    expect(walk.steps.filter((s) => s.focus).length, 'steps that zoom in').toBeGreaterThanOrEqual(2)
    expect(walk.steps.filter((s) => !s.focus).length, 'steps that show everything').toBeGreaterThanOrEqual(1)
    expect(walk.steps.flatMap((s) => s.packets ?? []).length, 'messages in the whole example').toBeGreaterThanOrEqual(6)

    walk.steps.forEach((step, i) => {
      const at = `step ${i + 1} "${step.title}"`
      expect(step.title.length, `${at}: title`).toBeGreaterThan(4)
      expect(step.title.length, `${at}: title too long`).toBeLessThanOrEqual(56)
      expect(step.subtitle.length, `${at}: subtitle`).toBeGreaterThan(8)
      expect(step.text.length, `${at}: text is too thin`).toBeGreaterThan(150)
      expect(step.text.length, `${at}: text is too long`).toBeLessThan(800)
      for (const fact of step.facts ?? []) expect(fact.length, `${at}: a fact is [name, value]`).toBe(2)
      for (const line of step.artefact?.text.split('\n') ?? []) expect(line.length, `${at}: artefact line too wide`).toBeLessThanOrEqual(78)

      const onStage = new Set(visibleAt(walk, i))
      const used = [...(step.show ?? []), ...(step.focus ?? []), ...(step.down ?? []), ...Object.keys(step.badges ?? {}), ...Object.keys(step.callouts ?? {}), ...(step.packets ?? []).flatMap((p) => p.path)]
      for (const id of used) {
        expect(nodes.has(id), `${at}: "${id}" is not a part of the real scene`).toBe(true)
        expect(onStage.has(id), `${at}: "${id}" is used before any step shows it`).toBe(true)
      }
      for (const text of Object.values(step.callouts ?? {})) expect(text.length, `${at}: callout too long: ${text}`).toBeLessThanOrEqual(52)
      for (const text of Object.values(step.badges ?? {})) expect(text.length, `${at}: badge too long: ${text}`).toBeLessThanOrEqual(26)

      expect(step.packets?.length ?? 0, `${at}: too many messages`).toBeLessThanOrEqual(6)
      for (const p of step.packets ?? []) {
        const msg = `${at}, message "${p.label}"`
        expect(KINDS, `${msg}: kind`).toContain(p.kind)
        expect(p.label.length, `${msg}: label too long for the tag`).toBeLessThanOrEqual(30)
        expect(p.info.length, `${msg}: info`).toBeGreaterThan(10)
        expect(p.path.length, `${msg}: path`).toBeGreaterThanOrEqual(2)
        p.path.slice(1).forEach((to, k) => expect(connected(p.path[k], to), `${msg}: no connection between "${p.path[k]}" and "${to}"`).toBe(true))
      }
    })
  })
})
