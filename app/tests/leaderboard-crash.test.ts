import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { RESULTS, START, leaderboardRank, leaderboardRun, type BoardStrategy, type CrashPoint } from '@runeazy/learn-engine/sim/scenarios/leaderboard'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'

/** What the history says each player should have: their start plus every result, each counted once. */
const truth = () => {
  const totals = { ...START }
  for (const r of RESULTS) totals[r.player] += r.points
  return totals
}
const POINTS: CrashPoint[] = ['after-commit', 'after-board']

describe('Leaderboard: applying results across PostgreSQL and Valkey', () => {
  it('keeps the board equal to the history at every crash point when it writes absolute totals', () => {
    for (const r of RESULTS) for (const at of POINTS) {
      const run = leaderboardRun('absolute', { match: r.match, at })
      expect(run.totals, `${r.match} ${at}`).toEqual(truth())
      expect(run.board, `${r.match} ${at}`).toEqual(truth())
    }
  })

  it('loses a result when it adds points only for new rows and the crash falls after the commit', () => {
    for (const r of RESULTS) {
      const run = leaderboardRun('if-new', { match: r.match, at: 'after-commit' })
      expect(run.lost, `${r.match}`).toBe(r.points)
      expect(run.board[r.player]).toBe(truth()[r.player] - r.points)
      // The same guard is right when the crash comes after the board write.
      expect(leaderboardRun('if-new', { match: r.match, at: 'after-board' }).consistent).toBe(true)
    }
  })

  it('counts a result twice when it adds points on every delivery and the crash falls after the board write', () => {
    for (const r of RESULTS) {
      expect(leaderboardRun('naive', { match: r.match, at: 'after-board' }).doubled, `${r.match}`).toBe(r.points)
      expect(leaderboardRun('naive', { match: r.match, at: 'after-commit' }).consistent).toBe(true)
    }
  })

  it('agrees for every strategy when nothing crashes, and redelivers only the crashed result', () => {
    for (const strategy of ['naive', 'if-new', 'absolute'] as BoardStrategy[]) expect(leaderboardRun(strategy, null).board).toEqual(truth())
    const run = leaderboardRun('absolute', { match: 8812, at: 'after-commit' })
    const deliveries = run.ops.filter((op) => op.system === 'kafka' && op.text.startsWith('deliver')).map((op) => op.match)
    expect(deliveries).toEqual([8810, 8811, 8812, 8812, 8813])
    // The offset for the crashed result is committed once, after the redelivery has been applied.
    expect(run.ops.filter((op) => op.text === 'commit offset after match 8812')).toHaveLength(1)
  })

  it('ranks by position or by shared rank', () => {
    expect(leaderboardRank(40, true)).toBe(3)
    expect(leaderboardRank(40, false)).toBe(5)
    expect(leaderboardRank(41, false)).toBe(3)
    expect(leaderboardRank(60, false)).toBe(1)
  })

  it('fulfils each experiment of the lesson through the engine', () => {
    const lesson = getLesson('design-leaderboard')!
    for (const [index, experiment] of lesson.experiments!.entries()) {
      const setup = lesson.tries![index]![0]
      const params = { ...controlDefaults(lesson.scene.sim), ...('set' in setup ? setup.set : {}) }
      const engine = new SimEngine(lesson.scene, 7)
      for (let tick = 0; tick < 400; tick++) engine.step(.05, { params, failed: [], mission: null })
      const stats = engine.drain().stats
      for (const target of experiment.expect ?? []) {
        const value = stats.find((stat) => stat.label === target.stat)?.num
        expect(value, `experiment ${index} ${target.stat}`).toBeDefined()
        if (target.goes === 'zero') expect(value).toBe(0)
        if (target.goes === 'above') expect(value).toBeGreaterThan(target.value!)
        if (target.goes === 'below') expect(value).toBeLessThan(target.value!)
      }
    }
  })
})
