import { describe, expect, it } from 'vitest'
import { getTech } from '@runeazy/learn-engine/tech'
import type { Lesson } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { visibleAt } from '@runeazy/learn-engine/lib/walkthrough'

/**
 * Every topic's walkthroughs must be playable and complete: parts exist and
 * are on stage before they are used, messages follow real connections, and
 * every step actually explains something.
 */
const KINDS = ['request', 'response', 'retry', 'error', 'internal']

describe.each(lessons.map((l) => [l.meta.id, l] as const))('walkthroughs: %s', (_id, lesson: Lesson) => {
  const nodes = new Map(lesson.scene.nodes.map((n) => [n.id, n]))
  const connected = (a: string, b: string) => lesson.scene.edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a))

  it('has three to six examples with an overview each', () => {
    expect(lesson.walkthroughs.length).toBeGreaterThanOrEqual(3)
    expect(lesson.walkthroughs.length).toBeLessThanOrEqual(6)
    expect(new Set(lesson.walkthroughs.map((w) => w.id)).size, 'duplicate example ids').toBe(lesson.walkthroughs.length)
    // A topic opens on its easiest example: how it works, for the first level the topic is taught at.
    const LEVELS = ['beginner', 'associate', 'professional', 'expert']
    const first = Math.min(...lesson.walkthroughs.map((w) => LEVELS.indexOf(w.level)))
    expect(lesson.walkthroughs[0]?.level, 'the first example is for the first level the topic is taught at').toBe(LEVELS[first])
    expect(lesson.walkthroughs[0]?.kind, 'the first example shows how it works').toBe('normal')
    for (const w of lesson.walkthroughs) {
      expect(w.title.length, `${w.id}: title`).toBeGreaterThan(5)
      expect(w.title.length, `${w.id}: title is too long for the example list`).toBeLessThanOrEqual(48)
      expect(w.summary.length, `${w.id}: summary`).toBeGreaterThan(30)
      expect(['beginner', 'associate', 'professional', 'expert'], `${w.id}: level`).toContain(w.level)
      expect(['normal', 'failure', 'tradeoff'], `${w.id}: kind`).toContain(w.kind)
      expect(w.overview?.text.length ?? 0, `${w.id}: overview text`).toBeGreaterThan(120)
      expect(w.overview?.facts?.length ?? 0, `${w.id}: overview facts`).toBeGreaterThanOrEqual(3)
    }
  })

  it('gives every part a label and a known product', () => {
    for (const node of lesson.scene.nodes) {
      expect(node.label, `label on ${node.id}`).toBeTruthy()
      if (node.tech) expect(getTech(node.tech), `tech "${node.tech}" on ${node.id}`).toBeDefined()
    }
    const positions = lesson.scene.nodes.map((n) => n.pos.join(','))
    expect(new Set(positions).size, 'two parts share a position').toBe(positions.length)
  })

  describe.each(lesson.walkthroughs.map((w) => [w.id, w] as const))('example %s', (_wid, w) => {
    it('has 5 to 8 steps that each explain something', () => {
      expect(w.steps.length).toBeGreaterThanOrEqual(5)
      expect(w.steps.length).toBeLessThanOrEqual(8)
      expect(w.steps[0].show?.length ?? 0, 'the first step must put parts on stage').toBeGreaterThan(0)
      w.steps.forEach((step, i) => {
        const at = `step ${i + 1} "${step.title}"`
        expect(step.title.length, `${at}: title`).toBeGreaterThan(4)
        expect(step.title.length, `${at}: title too long`).toBeLessThanOrEqual(56)
        expect(step.subtitle.length, `${at}: subtitle`).toBeGreaterThan(8)
        expect(step.text.length, `${at}: text is too thin`).toBeGreaterThan(180)
        expect(step.text.length, `${at}: text is too long to read in the panel`).toBeLessThan(1100)
        for (const fact of step.facts ?? []) expect(fact.length, `${at}: a fact is [name, value]`).toBe(2)
        if (step.artefact) {
          expect(step.artefact.title.length, `${at}: artefact title`).toBeGreaterThan(2)
          expect(step.artefact.text.length, `${at}: artefact text`).toBeGreaterThan(20)
          for (const line of step.artefact.text.split('\n')) {
            expect(line.length, `${at}: artefact line too wide: ${line}`).toBeLessThanOrEqual(78)
          }
        }
      })
    })

    it('shows real artefacts and facts', () => {
      expect(w.steps.filter((s) => s.artefact).length, 'steps with a config, log or command').toBeGreaterThanOrEqual(3)
      expect(w.steps.filter((s) => s.facts?.length).length, 'steps with a facts table').toBeGreaterThanOrEqual(3)
      expect(w.steps.filter((s) => s.callouts).length, 'steps with a callout').toBeGreaterThanOrEqual(3)
      expect(w.steps.filter((s) => s.focus).length, 'steps that zoom in').toBeGreaterThanOrEqual(2)
      expect(w.steps.filter((s) => !s.focus).length, 'steps that zoom out to everything').toBeGreaterThanOrEqual(1)
    })

    it('only uses parts that exist and are already on stage', () => {
      w.steps.forEach((step, i) => {
        const at = `step ${i + 1} "${step.title}"`
        const onStage = new Set(visibleAt(w, i))
        const used = [
          ...(step.show ?? []),
          ...(step.focus ?? []),
          ...(step.down ?? []),
          ...Object.keys(step.badges ?? {}),
          ...Object.keys(step.callouts ?? {}),
          ...(step.packets ?? []).flatMap((p) => p.path),
        ]
        for (const id of used) {
          expect(nodes.has(id), `${at}: "${id}" is not a part in scene.json`).toBe(true)
          expect(onStage.has(id), `${at}: "${id}" is used before any step shows it`).toBe(true)
        }
        for (const [a, b] of step.cut ?? []) {
          expect(onStage.has(a) && onStage.has(b), `${at}: cut connection ${a}-${b} is not on stage`).toBe(true)
          expect(connected(a, b), `${at}: no connection between "${a}" and "${b}" to cut`).toBe(true)
        }
        for (const text of Object.values(step.callouts ?? {})) expect(text.length, `${at}: callout too long: ${text}`).toBeLessThanOrEqual(52)
        for (const text of Object.values(step.badges ?? {})) expect(text.length, `${at}: badge too long: ${text}`).toBeLessThanOrEqual(26)
      })
    })

    it('sends messages along real connections', () => {
      const packets = w.steps.flatMap((s) => s.packets ?? [])
      expect(packets.length, 'messages in the whole example').toBeGreaterThanOrEqual(6)
      w.steps.forEach((step, i) => {
        expect(step.packets?.length ?? 0, `step ${i + 1}: too many messages for one step`).toBeLessThanOrEqual(8)
        for (const p of step.packets ?? []) {
          const at = `step ${i + 1}, message "${p.label}"`
          expect(KINDS, `${at}: kind`).toContain(p.kind)
          expect(p.path.length, `${at}: path`).toBeGreaterThanOrEqual(2)
          expect(p.label.length, `${at}: label too long for the tag`).toBeLessThanOrEqual(30)
          expect(p.info.length, `${at}: info`).toBeGreaterThan(10)
          p.path.slice(1).forEach((to, k) => {
            expect(connected(p.path[k], to), `${at}: no connection between "${p.path[k]}" and "${to}" in scene.json`).toBe(true)
          })
        }
      })
    })
  })
})
