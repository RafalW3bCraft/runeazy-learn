import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import {
  cellStates,
  cellWindow,
  exampleNext,
  ideaHeading,
  ideaNext,
  ideasOf,
  learnWalks,
  logLines,
  messageNow,
  monoPieces,
  paragraphs,
  shortTitle,
  type IdeaAt,
} from '@runeazy/learn-content/lessons/ideas'

/** The Understand screens' words (DESIGN.md 3 and 4, mock-ups 02 and 10), worked out without the store or the DOM. */
const at = (step: number, sent: number, moving = false, overview = false) => ({ overview, step, sent, moving })
const caching = lessons.find((l) => l.meta.id === 'caching')!

describe('the message on the stage now, and the cells of the strip', () => {
  it('is the one in flight, else the one that just landed; none before the first', () => {
    expect(messageNow(at(0, 2, true))).toBe(2)
    expect(messageNow(at(0, 3))).toBe(2)
    expect(messageNow(at(0, 0))).toBe(-1)
    expect(messageNow(at(0, 0, false, true))).toBe(-1)
  })

  it('message 3 of 4 in flight (02): two done, the third here, the fourth to come', () => {
    expect(cellStates(4, at(0, 2, true))).toEqual(['done', 'done', 'here', 'todo'])
    expect(cellStates(4, at(0, 0))).toEqual(['todo', 'todo', 'todo', 'todo'])
    expect(cellStates(2, at(0, 2))).toEqual(['done', 'here'])
  })

  it('keeps the message on the stage in view when there are more cells than room', () => {
    expect(cellWindow(4, 2, 4)).toEqual([0, 4])
    expect(cellWindow(7, -1, 4)).toEqual([0, 4])
    expect(cellWindow(7, 4, 4)).toEqual([3, 7])
    expect(cellWindow(8, 4, 4)).toEqual([3, 7])
    expect(cellWindow(8, 7, 4)).toEqual([4, 8])
    for (let here = 0; here < 9; here++) {
      const [a, b] = cellWindow(9, here, 4)
      expect(b - a).toBe(4)
      expect(here).toBeGreaterThanOrEqual(a)
      expect(here).toBeLessThan(b)
    }
  })
})

describe('numbers in mono', () => {
  it('sets the numbers of a sentence apart and joins back to it exactly', () => {
    const s = 'The app asks the database each time: about 50 ms.'
    const p = monoPieces(s)
    expect(p.filter((x) => x.mono).map((x) => x.text)).toEqual(['50 ms'])
    expect(p.map((x) => x.text).join('')).toBe(s)
    expect(monoPieces('One request misses and starts the 900 ms query').filter((x) => x.mono).map((x) => x.text)).toEqual(['900 ms'])
    expect(monoPieces('12:07:31, the cache is gone').filter((x) => x.mono).map((x) => x.text)).toEqual(['12:07:31'])
  })

  it('keeps every caption sentence of every topic exactly', () => {
    for (const lesson of lessons) {
      for (const w of [...learnWalks(lesson), ...lesson.walkthroughs])
        for (const step of w.steps) expect(monoPieces(step.subtitle ?? '').map((x) => x.text).join('')).toBe(step.subtitle ?? '')
    }
  })
})

describe('the real output', () => {
  it('lights what came back at a prompt (10)', () => {
    const lines = logLines('10.0.2.10:6379> GET home:bestsellers\n(nil)\n10.0.2.10:6379> TTL home:bestsellers\n(integer) -2')
    expect(lines.map((l) => l.n)).toEqual([1, 2, 3, 4])
    expect(lines.map((l) => l.lit)).toEqual([false, true, false, true])
  })

  it('lights nothing where nothing was typed at a prompt', () => {
    expect(logLines('Could not connect to Redis at 10.0.2.10:6379: Connection refused').map((l) => l.lit)).toEqual([false])
    expect(logLines('maxmemory 256mb\nmaxmemory-policy allkeys-lru').some((l) => l.lit)).toBe(false)
  })
})

describe('the words of the margin', () => {
  it('cuts a text into paragraphs', () => {
    expect(paragraphs('One.\n\nTwo.\n\n\nThree.')).toEqual(['One.', 'Two.', 'Three.'])
  })

  it('heads an idea with what it defines (02)', () => {
    expect(ideaHeading(ideasOf(caching)[0])).toBe('What a cache is')
    expect(ideaHeading({ id: 'overview', text: '**Replication** means keeping copies' })).toBe('What replication is')
    expect(ideaHeading({ id: 'overview', text: 'A **CDN** (Content Delivery Network) is a network' })).toBe('What a CDN is')
    expect(ideaHeading({ id: 'overview', text: 'Computers find each other by **IP addresses**.' })).toBe('The idea in short')
    expect(ideaHeading(ideasOf(caching)[1])).toBe('What it means')
  })

  it('shortens an example title for the position line, or leaves it out', () => {
    expect(shortTitle('One key expires, the database falls over')).toBe('One key expires')
    expect(shortTitle('What happens when you type a URL')).toBeUndefined()
  })
})

describe('Next on an idea (DESIGN.md 3)', () => {
  const ideas: IdeaAt[] = learnWalks(caching).map((w) => ({ term: w.title, scenes: w.steps.map((s) => ({ title: s.title, messages: s.packets?.length ?? 0 })) }))
  const after = { small: 'Next', large: 'Try it: experiment 1 of 5', then: { lead: 'Experiment 2 of 5' } }

  it('mid-scene: after message 4, scene 2 of 2, then idea 2 (02)', () => {
    const r = ideaNext(ideas, 0, at(0, 2, true), after)
    expect(r.small).toBe('After message 4: scene 2 of 2')
    expect(r.large).toBe('With a cache, a repeat read is fast')
    expect(r.then).toEqual({ lead: 'Idea 2 of 6:', rest: 'Cache-aside' })
    expect(r.go).toEqual({ to: 'step', step: 1 })
  })

  it('the last scene of an idea, played: the next idea, then the one after it', () => {
    const r = ideaNext(ideas, 0, at(1, 4), after)
    expect(r.small).toBe('Next: idea 2 of 6')
    expect(r.large).toBe('Cache-aside')
    expect(r.then).toEqual({ lead: 'Idea 3 of 6:', rest: 'Hit rate' })
    expect(r.go).toEqual({ to: 'item', item: 1 })
  })

  it('the last idea: what comes after the ideas', () => {
    const last = ideas.length - 1
    const r = ideaNext(ideas, last, at(ideas[last].scenes.length - 1, 99), after)
    expect(r).toMatchObject({ small: 'Next', large: 'Try it: experiment 1 of 5', then: { lead: 'Experiment 2 of 5' }, go: { to: 'on' } })
    // The idea before it leads into the last one, and Then names what follows the ideas.
    expect(ideaNext(ideas, last - 1, at(ideas[last - 1].scenes.length - 1, 99), after).then).toEqual({ lead: 'Try it: experiment 1 of 5' })
  })
})

describe('Next on an example (DESIGN.md 3)', () => {
  const stampede = caching.walkthroughs.find((w) => w.id === 'cache-stampede')!
  const steps = stampede.steps.map((s) => s.title)
  const examples = ['When the cache (Redis) goes down', stampede.title, 'An old price gets stuck in the cache']
  const after = { small: 'Next', large: 'Try it: experiment 1 of 5' }

  it('step 2, message 3 of 4 (10): step 3 next, step 4 then', () => {
    const r = exampleNext(steps, at(1, 2, true), examples, 1, after)
    expect(r.small).toBe('Next: Step 3 of 6')
    expect(r.large).toBe('180 requests ask for the same query')
    expect(r.then).toEqual({ lead: 'Step 4 of 6:', rest: 'No connections left: the whole shop stalls' })
  })

  it('from the overview, step 1; on the last step, the next example; after the last, what follows', () => {
    expect(exampleNext(steps, at(0, 0, false, true), examples, 1, after)).toMatchObject({ small: 'Next: Step 1 of 6', go: { to: 'step', step: 0 } })
    expect(exampleNext(steps, at(5, 8), examples, 1, after)).toMatchObject({ small: 'Next: Example 3 of 3', large: examples[2], go: { to: 'item', item: 2 } })
    expect(exampleNext(steps, at(5, 8), examples, 2, after)).toMatchObject({ small: 'Next', large: after.large, go: { to: 'on' } })
  })
})
