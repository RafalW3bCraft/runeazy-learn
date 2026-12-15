import { describe, expect, it } from 'vitest'
import { systemDesignReading } from '@runeazy/learn-engine/sim/scenarios/systemDesign'
import { streamJoin } from '@runeazy/learn-engine/sim/scenarios/systemDesignMath'
import { getLesson } from '@runeazy/learn-content/lessons'
import { CASE_TOPICS } from '../src/lib/casebook'
import { SUBJECTS } from '../src/lib/explore'
import { PLAN150, systemDesignLessonId } from '../src/lib/plan150'

describe('the System design map', () => {
  it('links every planned topic and case prerequisite to a full lesson', () => {
    const subject = SUBJECTS.find(({ id }) => id === 'system-design')!
    const visible = subject.levels.flatMap(({ items }) => items)
    expect(visible.every((item) => typeof item === 'string')).toBe(true)
    for (const [id] of [...Object.values(PLAN150).flat(), ...CASE_TOPICS]) {
      const lessonId = systemDesignLessonId(id)
      expect(visible, id).toContain(lessonId)
      expect(getLesson(lessonId)?.walkthroughs.length, id).toBeGreaterThan(0)
    }
  })

  it('applies Paxos value preservation only when it is enabled', () => {
    expect(systemDesignReading('paxos', { x: 2, y: '1' }).value).toBe(0)
    expect(systemDesignReading('paxos', { x: 2, y: '0' }).value).toBe(1)
    expect(systemDesignReading('paxos', { x: 1, y: '0' }).value).toBe(0)
  })

  it('applies the join window separately from the grace period', () => {
    expect(systemDesignReading('stream-joins', { x: 4, y: 2 }).value).toBe(3)
    expect(systemDesignReading('stream-joins', { x: 4, y: 3 }).value).toBe(4)
    expect(systemDesignReading('stream-joins', { x: 6, y: 3 }).value).toBe(6)
    expect(systemDesignReading('stream-joins', { x: 4, y: 6 }).value).toBe(4)
  })

  it('loses the late ad-3 click by store retention, as Kafka 4.4 does, not by delay over window + grace', () => {
    // Impression at 2, click at 5 arriving when the impressions store is at 12: the impression is 10 s old.
    expect(streamJoin(4, 2)).toEqual({ joined: 3, late: 1, unmatched: 2 }) // retention 10: expired
    expect(streamJoin(4, 3)).toEqual({ joined: 4, late: 0, unmatched: 2 }) // retention 11: still there
    // Delay 7 is over 5 + 1, which the documented rule would drop, but retention 11 still holds the impression.
    expect(streamJoin(5, 1)).toEqual({ joined: 5, late: 0, unmatched: 1 })
  })
})
