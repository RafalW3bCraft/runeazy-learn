import { describe, expect, it } from 'vitest'
import type { Lesson } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { ideasOf, learnWalks } from '@runeazy/learn-content/lessons/ideas'
import { visibleAt } from '@runeazy/learn-engine/lib/walkthrough'

/**
 * The Learn step, idea by idea. Every topic's ideas come from its content.md; where a topic has scenes
 * (learn.json) each scene belongs to an idea, plays on parts that exist along real connections, and is short.
 */
const KINDS = ['request', 'response', 'retry', 'error', 'internal']
const EMOJI = /\p{Extended_Pictographic}/u

describe.each(lessons.map((l) => [l.meta.id, l] as const))('learn: %s', (_id, lesson: Lesson) => {
  const ideas = ideasOf(lesson)

  it('has an overview and three to eight named ideas', () => {
    expect(ideas[0]?.id).toBe('overview')
    expect(ideas.length).toBeGreaterThanOrEqual(4)
    expect(ideas.length).toBeLessThanOrEqual(9)
    expect(new Set(ideas.map((i) => i.id)).size, 'two ideas share a name').toBe(ideas.length)
    for (const idea of ideas) expect(idea.text.length, `${idea.term}: what it means`).toBeGreaterThan(30)
  })

  if (!lesson.learn?.length) return
  const scenes = lesson.learn
  const nodes = new Map(lesson.scene.nodes.map((n) => [n.id, n]))
  const connected = (a: string, b: string) => lesson.scene.edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a))
  const walks = learnWalks(lesson)

  it('has one scene for every idea, and none for an idea that does not exist', () => {
    const terms = ideas.map((i) => i.term.toLowerCase())
    for (const s of scenes) expect(terms, `scene "${s.idea}" names no idea of content.md`).toContain(s.idea.toLowerCase())
    expect(ideas.filter((i) => !i.scene).map((i) => i.term), 'ideas without a scene').toEqual([])
    expect(new Set(scenes.map((s) => s.idea.toLowerCase())).size, 'two scenes for one idea').toBe(scenes.length)
  })

  describe.each(scenes.map((s) => [s.idea, s] as const))('scene %s', (idea, scene) => {
    const walk = walks.find((w) => w.title.toLowerCase() === idea.toLowerCase())!

    it('is short: one to three steps with a title and a line under it', () => {
      expect(scene.steps.length).toBeGreaterThanOrEqual(1)
      expect(scene.steps.length).toBeLessThanOrEqual(3)
      scene.steps.forEach((step, i) => {
        const at = `step ${i + 1} "${step.title}"`
        expect(step.title.length, `${at}: title`).toBeGreaterThan(8)
        expect(step.title.length, `${at}: title too long`).toBeLessThanOrEqual(48)
        expect(step.subtitle?.length ?? 0, `${at}: subtitle`).toBeGreaterThan(12)
        expect(step.subtitle?.length ?? 0, `${at}: subtitle is one short sentence`).toBeLessThanOrEqual(84)
        for (const text of [step.title, step.subtitle ?? '', ...Object.values(step.callouts ?? {}), ...Object.values(step.badges ?? {}), ...(step.packets ?? []).flatMap((p) => [p.label, p.info])]) {
          expect(text.includes('—'), `${at}: no em dashes: ${text}`).toBe(false)
          expect(EMOJI.test(text), `${at}: no emoji: ${text}`).toBe(false)
        }
      })
      // Something moves or is pointed at: a scene is not a still picture.
      const moving = scene.steps.reduce((n, s) => n + (s.packets?.length ?? 0), 0)
      const marked = scene.steps.filter((s) => s.callouts || s.badges || s.down?.length || s.cut?.length).length
      expect(moving + marked, 'the scene shows something').toBeGreaterThan(0)
      expect(moving, 'messages in the scene').toBeGreaterThanOrEqual(2)
    })

    it('only uses parts that exist and are on stage', () => {
      walk.steps.forEach((step, i) => {
        const at = `step ${i + 1} "${step.title}"`
        const onStage = new Set(visibleAt(walk, i))
        const used = [...(step.show ?? []), ...(step.focus ?? []), ...(step.down ?? []), ...Object.keys(step.badges ?? {}), ...Object.keys(step.callouts ?? {}), ...(step.packets ?? []).flatMap((p) => p.path)]
        for (const id of used) {
          expect(nodes.has(id), `${at}: "${id}" is not a part in scene.json`).toBe(true)
          expect(onStage.has(id), `${at}: "${id}" is not on stage; add it to "show" (parts only examples use are not there by themselves)`).toBe(true)
        }
        for (const [a, b] of step.cut ?? []) expect(connected(a, b), `${at}: no connection between "${a}" and "${b}" to cut`).toBe(true)
        for (const text of Object.values(step.callouts ?? {})) expect(text.length, `${at}: callout too long: ${text}`).toBeLessThanOrEqual(52)
        for (const text of Object.values(step.badges ?? {})) expect(text.length, `${at}: badge too long: ${text}`).toBeLessThanOrEqual(26)
      })
    })

    it('sends a few messages along real connections', () => {
      scene.steps.forEach((step, i) => {
        expect(step.packets?.length ?? 0, `step ${i + 1}: too many messages for one step`).toBeLessThanOrEqual(7)
        for (const p of step.packets ?? []) {
          const at = `step ${i + 1}, message "${p.label}"`
          expect(KINDS, `${at}: kind`).toContain(p.kind)
          expect(p.path.length, `${at}: a message goes from one part to another`).toBeGreaterThanOrEqual(2)
          expect(p.label.length, `${at}: label`).toBeGreaterThan(1)
          expect(p.label.length, `${at}: label too long for the tag`).toBeLessThanOrEqual(28)
          expect(p.info.length, `${at}: info`).toBeGreaterThan(10)
          expect(p.info.length, `${at}: info is one sentence`).toBeLessThanOrEqual(110)
          for (let k = 1; k < p.path.length; k++) expect(connected(p.path[k - 1], p.path[k]), `${at}: no connection ${p.path[k - 1]} to ${p.path[k]}`).toBe(true)
        }
      })
    })
  })
})
