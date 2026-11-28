import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { resetIsTask, taskTitle } from '@runeazy/learn-engine/lib/loop'
import { useAppStore } from '../src/store/useAppStore'
import { lastMove, RESET_MOVE } from '../src/ui/practise/useMove'

const caching = getLesson('caching')!
const first = caching.experiments![0]

describe('Reset is the move when the task is to press Reset (caching experiment 1)', () => {
  it('names Reset as the task', () => {
    expect(resetIsTask(first.do)).toBe(true)
    const controls = caching.scene.sim?.controls ?? []
    expect(taskTitle(first.do, controls).find((p) => p.kind === 'hl')?.text).toBe('Reset')
  })

  it('gives a move after the learner presses Reset, at the empty start', () => {
    const task = { mode: 'experiment' as const, lesson: caching, fails: [], resetTask: true }
    expect(lastMove([], task)).toBeUndefined()
    useAppStore.getState().resetSim()
    const events = useAppStore.getState().events
    expect(events.at(-1)?.kind).toBe('reset')
    expect(lastMove(events, task)).toEqual(RESET_MOVE)
    expect(RESET_MOVE.t).toBe(0)
  })

  it('does not count a Reset as the move of a task that moves a control', () => {
    const events = [{ t: 0, kind: 'reset' as const, text: 'Reset' }]
    expect(lastMove(events, { mode: 'experiment', lesson: caching, controlKey: 'cacheSize', fails: [] })).toBeUndefined()
  })

  it('counts a later move of the task over the Reset', () => {
    const events = [
      { t: 0, kind: 'reset' as const, text: 'Reset' },
      { t: 4, kind: 'set' as const, key: 'cacheSize', from: 15, to: 40, text: 'Cache size 15 to 40' },
    ]
    const m = lastMove(events, { mode: 'experiment', lesson: caching, controlKey: 'cacheSize', fails: [], resetTask: true })
    expect(m?.t).toBe(4)
  })
})

import { formatWatch, metricDigits, watchedNow } from '@runeazy/learn-engine/lib/loop'

describe('a watched number has one value and one precision on the stage and in Watch', () => {
  it('shows rates with one decimal, percents whole, counts as they are', () => {
    expect(metricDigits('Database reads / s', '2')).toBe(1)
    expect(formatWatch(1.04, 'Database reads / s', '1')).toBe('1.0')
    expect(formatWatch(2, 'Database reads / s', '2.0')).toBe('2.0')
    expect(formatWatch(78.6, 'Cache hit rate', '79%')).toBe('79%')
    expect(formatWatch(13, 'Items in cache', '13')).toBe('13')
  })
  it('reads the mean of the last 5 s after the move from the history', () => {
    // Samples every EVERY seconds up to t = end: a step from 2 to 1 long before the end reads 1.
    const history = [...Array(40).fill(2), ...Array(40).fill(1)]
    expect(watchedNow(history, 100, undefined)).toBeCloseTo(1)
  })
})

import { headlineNames } from '@runeazy/learn-engine/lib/watch'

describe('the Sandbox watches the topic\'s headline pair (14)', () => {
  it('picks the two numbers the experiments watch most', () => {
    expect(headlineNames(caching.experiments!.map((e) => e.watch)).slice(0, 2)).toEqual(['Cache hit rate', 'Database reads / s'])
    expect(headlineNames([['a', 'b'], ['b']])).toEqual(['b', 'a'])
  })
})

import { listName } from '@runeazy/learn-engine/stage/PartList'

describe('the phone part list uses short names (06, 15 phone)', () => {
  it('leaves out the product in brackets and Server before a number', () => {
    expect(listName('Cache (Redis)')).toBe('Cache')
    expect(listName('Memcached Server 1')).toBe('Memcached 1')
    expect(listName('Web Server')).toBe('Web Server')
    expect(listName('Server A')).toBe('Server A')
  })
})
