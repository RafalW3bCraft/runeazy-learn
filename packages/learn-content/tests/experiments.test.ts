import { describe, expect, it } from 'vitest'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import type { Lesson, Params, SolveStep } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'

/**
 * A thing to try is an experiment in four moments: say what will happen, do it, watch the numbers, get the
 * reason. experiments.json holds the words of each "## Try it" item of content.md sorted by those moments, so
 * the screen can show each when it is needed. These tests keep the two in step and make sure nothing was lost.
 */

/** The raw items of the numbered list under "## Try it". */
function tryItems(markdown: string): string[] {
  const section = markdown.split(/^## /m).find((part) => /^try it\s*\n/i.test(part)) ?? ''
  const items: string[] = []
  for (const line of section.split('\n').slice(1)) {
    const start = /^\d+\.\s+(.*)$/.exec(line)
    if (start) items.push(start[1])
    else if (items.length && line.trim()) items[items.length - 1] += ' ' + line.trim()
  }
  return items
}

const bare = (s: string) => s.replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim()
const lower = (s: string) => bare(s).toLowerCase()
const words = (s: string) => [...new Set(lower(s).match(/[a-z][a-z'-]{3,}/g) ?? [])]
const bolds = (s: string) => [...s.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1])
const numbers = (s: string) => bare(s).match(/\d+(?:\.\d+)?/g) ?? []

/** Every name a live number has had on the stage while the topic's set-ups were applied one after another, and each on its own. */
function liveNames(l: Lesson): Set<string> {
  const names = new Set<string>()
  const STEP = 1 / 20
  const run = (engine: SimEngine, seconds: number, params: Params, failed: string[]) => {
    for (let t = 0; t < seconds; t += STEP) {
      engine.step(STEP, { params, failed, mission: null })
      if (Math.round(t / STEP) % 40 === 0) for (const s of engine.drain().stats) names.add(s.label)
    }
    for (const s of engine.drain().stats) names.add(s.label)
  }
  const apply = (setup: SolveStep[] | null, params: Params, failed: string[]) => {
    for (const step of setup ?? []) {
      if ('set' in step) params = { ...params, ...step.set }
      else if ('fail' in step) failed = [...new Set([...failed, ...step.fail])]
      else if ('recover' in step) failed = failed.filter((id) => !step.recover.includes(id))
    }
    return { params, failed }
  }
  const defaults = controlDefaults(l.scene.sim)
  // One after another, as a learner goes down the list.
  const engine = new SimEngine(l.scene, 5)
  let state = { params: defaults, failed: [] as string[] }
  run(engine, 12, state.params, state.failed)
  for (const setup of l.tries ?? []) {
    state = apply(setup, state.params, state.failed)
    run(engine, 16, state.params, state.failed)
  }
  // And each from a fresh start.
  for (const setup of l.tries ?? []) {
    const fresh = new SimEngine(l.scene, 9)
    const s = apply(setup, defaults, [])
    run(fresh, 16, s.params, s.failed)
  }
  return names
}

const withTries = lessons.filter((l) => l.tries).map((l) => [l.meta.id, l] as const)

describe.each(withTries)('experiments: %s', (_id, l) => {
  const items = tryItems(l.content)
  const ideas = (l.learn ?? []).map((s) => s.idea)

  it('has one experiment for each thing to try, in the same order', () => {
    expect(l.experiments, 'experiments.json').toBeDefined()
    expect(l.experiments!.length, 'one entry per item of "## Try it"').toBe(items.length)
    expect(l.tries!.length).toBe(items.length)
  })

  it('says what to do, what to watch, what happens and why', () => {
    const names = liveNames(l)
    for (const [i, e] of (l.experiments ?? []).entries()) {
      const at = `experiment ${i + 1}`
      expect(Array.isArray(e.do) && e.do.length >= 1 && e.do.length <= 5, `${at}: one to five actions`).toBe(true)
      for (const action of e.do) {
        expect(bare(action).length, `${at}: an action is a short instruction: "${action}"`).toBeGreaterThanOrEqual(8)
        expect(bare(action).length, `${at}: an action is a short instruction: "${action}"`).toBeLessThanOrEqual(170)
      }
      expect(Array.isArray(e.watch) && e.watch.length >= 1 && e.watch.length <= 4, `${at}: one to four numbers to watch`).toBe(true)
      for (const name of e.watch) expect(names.has(name), `${at}: "${name}" is not a live number of this topic. They are: ${[...names].join(' | ')}`).toBe(true)
      expect(new Set(e.watch).size, `${at}: the same number twice`).toBe(e.watch.length)
      expect(Array.isArray(e.see) && e.see.length >= 1 && e.see.length <= 7, `${at}: one to seven observations`).toBe(true)
      for (const seen of e.see) {
        expect(bare(seen).length, `${at}: an observation is one thing to notice: "${seen}"`).toBeGreaterThanOrEqual(15)
        expect(bare(seen).length, `${at}: an observation is too long to read while watching: "${seen}"`).toBeLessThanOrEqual(260)
      }
      expect(bare(e.why).length, `${at}: the reason`).toBeGreaterThanOrEqual(40)
      expect(bare(e.why).length, `${at}: the reason is a few sentences at most`).toBeLessThanOrEqual(520)
      expect(e.see.map(lower), `${at}: the reason must not repeat an observation`).not.toContain(lower(e.why))
      if (e.then !== undefined) {
        expect(bare(e.then).length, `${at}: then`).toBeGreaterThanOrEqual(8)
        expect(bare(e.then).length, `${at}: then`).toBeLessThanOrEqual(600)
      }
      if (e.wait !== undefined) expect(e.wait >= 3 && e.wait <= 90, `${at}: wait is 3 to 90 seconds`).toBe(true)
      if (e.idea !== undefined) expect(ideas, `${at}: "${e.idea}" is not an idea of this topic`).toContain(e.idea)
      for (const text of [...e.do, ...e.see, e.why, e.then ?? '']) {
        expect(text, `${at}: no em dash`).not.toMatch(/[—–]/)
        expect(text, `${at}: no emoji`).not.toMatch(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u)
        expect((text.match(/\*\*/g) ?? []).length % 2, `${at}: unbalanced ** in "${text}"`).toBe(0)
      }
    }
  })

  it('loses nothing the list item said', () => {
    for (const [i, e] of (l.experiments ?? []).entries()) {
      const at = `experiment ${i + 1}`
      const item = items[i] ?? ''
      const all = lower([...e.do, ...e.see, e.why, e.then ?? ''].join(' '))
      for (const name of bolds(item)) expect(all, `${at}: the name "${name}" of the list item is gone`).toContain(name.toLowerCase())
      for (const n of numbers(item)) expect(bare([...e.do, ...e.see, e.why, e.then ?? ''].join(' ')), `${at}: the number ${n} of the list item is gone`).toContain(n)
      const had = words(item)
      const kept = had.filter((w) => all.includes(w))
      expect(kept.length / Math.max(1, had.length), `${at}: too many words of the list item are gone: ${had.filter((w) => !all.includes(w)).join(', ')}`).toBeGreaterThanOrEqual(0.85)
    }
  })

  it('most experiments name the idea they show, and every quiz question names the idea it is about', () => {
    const named = (l.experiments ?? []).filter((e) => e.idea).length
    expect(named, 'experiments with an idea').toBeGreaterThanOrEqual(Math.ceil(items.length * 0.6))
    for (const [i, q] of l.quiz.entries()) {
      expect(q.idea, `quiz question ${i + 1} has no idea`).toBeDefined()
      expect(ideas, `quiz question ${i + 1}: "${q.idea}" is not an idea of this topic`).toContain(q.idea)
    }
  })
})
