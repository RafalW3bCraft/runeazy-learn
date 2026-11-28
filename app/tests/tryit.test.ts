import { describe, expect, it } from 'vitest'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import type { Params, SolveStep } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { tryList } from '../src/lib/markdown'
import { countable, statKey, statNumber } from '@runeazy/learn-engine/lib/metrics'
import { setupMatches } from '@runeazy/learn-engine/lib/tries'

/** Try it is played as a small game: guess, do it, watch a graph move, and the goal ticks itself. */
describe('a thing to try ticks itself when the live system is in the state it asks for', () => {
  const steps: SolveStep[] = [{ set: { rps: 12, work: 1000 } }, { recover: ['db'] }, { fail: ['web'] }]

  it('needs every control it moves, every part it breaks and every part it mends', () => {
    expect(setupMatches(steps, { rps: 12, work: 1000, workers: 8 }, ['web'])).toBe(true)
    expect(setupMatches(steps, { rps: 12, work: 400 }, ['web']), 'a control is elsewhere').toBe(false)
    expect(setupMatches(steps, { rps: 12, work: 1000 }, []), 'the part is still up').toBe(false)
    expect(setupMatches(steps, { rps: 12, work: 1000 }, ['web', 'db']), 'a part that should be up is down').toBe(false)
    expect(setupMatches([], {}, [])).toBe(true)
  })

  /** What "Set it up for me" does to the live system. */
  const apply = (setup: SolveStep[], params: Params, failed: string[]) => {
    for (const step of setup) {
      if ('set' in step) params = { ...params, ...step.set }
      else if ('fail' in step) failed = [...new Set([...failed, ...step.fail])]
      else if ('recover' in step) failed = failed.filter((id) => !step.recover.includes(id))
    }
    return { params, failed }
  }

  it.each(lessons.filter((l) => l.tries).map((l) => [l.meta.id, l] as const))('%s: the first goal is met by pressing play, and every setup reaches its own goal', (_id, l) => {
    const defaults = controlDefaults(l.scene.sim)
    expect(setupMatches(l.tries![0]!, defaults, []), 'the first thing to try starts from the defaults').toBe(true)
    // Whatever the learner did before, "Set it up for me" must put the system in a state that counts.
    const messy = apply(l.tries!.flatMap((t) => t ?? []), defaults, [])
    for (const [i, setup] of l.tries!.entries()) {
      if (!setup) continue
      const after = apply(setup, messy.params, messy.failed)
      expect(setupMatches(setup, after.params, after.failed), `thing to try ${i + 1}`).toBe(true)
    }
  })
})

describe.each(lessons.filter((l) => l.missions.length === 0).map((l) => [l.meta.id, l] as const))('guess first: %s', (_id, l) => {
  it('asks what will happen before each thing to try, with one right answer', () => {
    const things = tryList(l.content)
    expect(l.guesses, 'guesses.json').toBeDefined()
    expect(l.guesses!.length, 'one entry per thing to try').toBe(things.length)
    const asked = l.guesses!.filter((g) => g !== null)
    expect(asked.length, 'nearly every thing to try has a guess').toBeGreaterThanOrEqual(things.length - 1)
    for (const [i, g] of l.guesses!.entries()) {
      if (!g) continue
      const at = `guess ${i + 1}`
      expect(g.options.length, at).toBeGreaterThanOrEqual(2)
      expect(g.options.length, at).toBeLessThanOrEqual(3)
      expect(new Set(g.options).size, `${at}: the same option twice`).toBe(g.options.length)
      for (const option of g.options) {
        expect(option.length, `${at}: "${option}" is too short`).toBeGreaterThanOrEqual(3)
        expect(option.length, `${at}: "${option}" is too long for a button`).toBeLessThanOrEqual(72)
      }
      expect(Number.isInteger(g.answer) && g.answer >= 0 && g.answer < g.options.length, `${at}: answer`).toBe(true)
      if (g.q) expect(g.q.endsWith('?'), `${at}: a question ends with a question mark`).toBe(true)
    }
    // The right answer must not always sit in the same place.
    expect(new Set(asked.map((g) => g!.answer)).size, 'the right answer is always in the same place').toBeGreaterThanOrEqual(2)
  })
})

describe('a graph for every number', () => {
  it('reads a number out of what a stat shows', () => {
    expect(statNumber({ num: 3.3, value: '3.3' })).toBe(3.3)
    expect(statNumber({ value: '4 of 4' })).toBe(4)
    expect(statNumber({ value: '407 ms' })).toBe(407)
    expect(statNumber({ value: '43%' })).toBe(43)
    expect(statNumber({ value: 'v12' })).toBe(12)
    expect(statNumber({ value: '$360 (4 × $90)' })).toBe(360)
    expect(statNumber({ value: '1/4 busy · 0 waiting' })).toBe(1)
    expect(statNumber({ value: 'connected' }), 'words have nothing to draw').toBeUndefined()
    expect(statNumber({ value: '–' })).toBeUndefined()
  })

  it('keeps one history per part and name', () => {
    expect(statKey({ node: 'web', label: 'Busy now' })).toBe('web|Busy now')
    expect(statKey({ node: 'app1', label: 'Busy' })).not.toBe(statKey({ node: 'app2', label: 'Busy' }))
  })

  it('counts a plain number up and down, and leaves other text alone', () => {
    expect(countable('407 ms')).toEqual({ before: '', n: 407, digits: 0, after: ' ms' })
    expect(countable('3.3')).toEqual({ before: '', n: 3.3, digits: 1, after: '' })
    expect(countable('v12')).toEqual({ before: 'v', n: 12, digits: 0, after: '' })
    expect(countable('4 of 4'), 'two numbers: shown as it is').toBeNull()
    expect(countable('idle')).toBeNull()
  })
})
