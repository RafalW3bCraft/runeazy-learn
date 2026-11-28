import { describe, expect, it } from 'vitest'
import { fixtureLsn, quorumRead, replicaReplies, sessionComparison, walGap, walSamples } from '../src/ui/incidents/replicaReads'
import questions from '@runeazy/learn-content/lessons/73-quorums/quiz.json'

describe('replica read exercises', () => {
  it('keeps the quiz deadline and duplicate packet records consistent with the lab', () => {
    const deadline = questions[1].evidence!
    const arrivals = replicaReplies.filter(replica => deadline.rows.some(
      ([id, version, time]) => id === replica.id && version === 'v' + replica.version && time === replica.at + ' ms',
    )).map(replica => replica.id)
    expect(quorumRead(1, arrivals).version).toBe(11)
    expect(quorumRead(2, arrivals).version).toBeNull()
    const packets = questions[2].evidence!.rows
    expect(packets).toHaveLength(2)
    expect(new Set(packets.map(row => row[1]))).toEqual(new Set(['B']))
  })
  it('isolates a different growing adjacent byte gap in each WAL report pair', () => {
    for (const [scenario, boundary] of [2, 0, 1].entries()) {
      const { first, last } = walSamples[scenario]
      for (let i = 0; i < 3; i++) {
        expect(walGap(first, i)).toBe(i === boundary ? 4 : 0)
        expect(walGap(last, i)).toBe(i === boundary ? 8 : 0)
      }
      expect(fixtureLsn(last[0])).toBe('0/1C00000')
    }
  })
  it('counts distinct replies in arrival order and reconciles only the first R', () => {
    expect(quorumRead(2, ['C', 'C'])).toMatchObject({ version: null, observedOverlap: 0 })
    expect(quorumRead(1, ['B', 'C'])).toMatchObject({ version: 11, observedOverlap: 0 })
    expect(quorumRead(2, ['B', 'C'])).toMatchObject({ version: 12, observedOverlap: 1 })
    for (let mask = 0; mask < 8; mask++) {
      const onTime = replicaReplies.filter((_, i) => mask & (1 << i)).map((r) => r.id)
      for (const required of [1, 2, 3]) {
        const result = quorumRead(required, onTime)
        expect(result.used).toHaveLength(Math.min(required, onTime.length))
        expect(result.version === null).toBe(onTime.length < required)
        if (result.version !== null) expect(result.observedOverlap).toBeGreaterThanOrEqual(result.minimumOverlap)
      }
    }
  })
  it('enforces the writer session minimum and preserves fresh-session availability', () => {
    expect(sessionComparison.run(0)).toMatchObject({ passed: false, rows: [['Reachable', 'North · v7', 'North · v7'], ['Unreachable', 'North · v7', 'North · v7']] })
    expect(sessionComparison.run(1)).toMatchObject({ passed: false, rows: [['Reachable', 'South · v12', 'South · v12'], ['Unreachable', 'Unavailable', 'Unavailable']] })
    expect(sessionComparison.run(2)).toMatchObject({ passed: true, rows: [['Reachable', 'South · v12', 'North · v7'], ['Unreachable', 'Unavailable', 'North · v7']] })
  })
})
