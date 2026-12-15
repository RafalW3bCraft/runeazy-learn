import { describe, expect, it } from 'vitest'
import { watchedNow } from '@runeazy/learn-engine/lib/loop'

// Review ledger: a watched number on the stage (mtu-loss-latency's Throughput) kept its last value while the
// experiment was paused, when a word readout changed at once. Paused, no sample comes after a move, so the stage's
// label must show the live value (watchedNow gives nothing), and while playing read the history as before.
describe('a watched number changed while paused shows its new value at once', () => {
  const history = Array(40).fill(100) // 100 Mb/s for the last 20 s, the last sample at t = 50
  const end = 50

  it('gives nothing to average when the move came after the last sample and the system is paused', () => {
    expect(watchedNow(history, end, 50, true)).toBeUndefined()
    expect(watchedNow(history, end, 50.2, true)).toBeUndefined()
  })

  it('reads the history as before while playing, and for a move the history already follows', () => {
    expect(watchedNow(history, end, 50)).toBe(100)
    expect(watchedNow(history, end, 50, false)).toBe(100)
    expect(watchedNow(history, end, 40, true)).toBe(100)
    expect(watchedNow(history, end, undefined, true)).toBe(100)
  })
})

import type { Lesson } from '@runeazy/learn-engine/types'
import type { Stat } from '@runeazy/learn-engine/sim/types'
import { readWatched } from '../src/ui/practise/WatchItem'
import type { Move } from '../src/ui/practise/useMove'

describe("Watch's now is the stage label's number, paused or playing", () => {
  const lesson = { scene: { nodes: [] } } as unknown as Lesson
  const key = 'client|Throughput'
  const history = Array(40).fill(100) // the last sample, at t = 50, reads 100 Mb/s
  const live: Stat = { node: 'client', label: 'Throughput', value: '22 Mb/s', num: 22 }
  const move: Move = { t: 50, by: 'hand', label: 'Loss 0% → 0.1%', name: 'Loss' }

  it('shows the live value when paused with the move after the last sample, as the stage label does', () => {
    const w = readWatched(lesson, key, live, history, 50, move, true)
    expect(w?.nowValue).toBe(22)
    expect(w?.now).toBe('22.0') // a rate: one decimal, as on the stage
    expect(watchedNow(history, 50, move.t, true)).toBeUndefined() // the stage label falls back to the live value too
  })

  it('reads the mean of the history as before while playing', () => {
    const w = readWatched(lesson, key, live, history, 50, move, false)
    expect(w?.nowValue).toBe(100)
    expect(w?.nowValue).toBe(watchedNow(history, 50, move.t, false))
  })
})
