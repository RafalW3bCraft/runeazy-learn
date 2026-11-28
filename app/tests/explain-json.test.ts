import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { EXPLAINERS, SPECS } from '../src/ui/explain/registry'
import { problems } from '../src/ui/explain/validate'

/*
 * Every explain.json (src/ui/explain/spec.ts is the format): each entry belongs to a real idea of its topic, uses a
 * kind and tones that exist, names only actors, nodes, rows, bars and lanes it set up, and keeps every text within
 * the limits the pictures are laid out for.
 */

describe('explain.json', () => {
  const topics = Object.keys(SPECS)
  it('is read for the topics that have one', () => {
    for (const t of topics) expect(getLesson(t), t).toBeDefined()
  })
  for (const topic of topics) {
    it(`${topic}: every entry is a real idea, drawn within its limits`, () => {
      const lesson = getLesson(topic)!
      const ideas = ideasOf(lesson).map((i) => i.id)
      const specs = SPECS[topic]
      expect(Array.isArray(specs), topic).toBe(true)
      expect(new Set(specs.map((s) => s.idea)).size, `${topic}: an idea has two entries`).toBe(specs.length)
      if (lesson.meta.ideaView === '2d') expect(new Set(Object.keys(EXPLAINERS[topic]))).toEqual(new Set(ideas))
      const all = specs.flatMap((s) => problems(s, ideas).map((p) => `${s.idea}: ${p}`))
      expect(all, topic).toEqual([])
    })
  }
})
