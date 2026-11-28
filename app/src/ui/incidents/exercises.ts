// Each action advances one complete 10-second observation window. Rates are deterministic
// so replaying a decision from the same snapshot produces comparable evidence.
export interface Incident<S, A extends string> {
  title: string
  brief: string
  policy: string
  control: string
  actions: { value: A; label: string }[]
  initial: S
  columns: string[]
  rows: (s: S) => (number | string)[][]
  advance: (s: S, action: A) => S
  summary: (s: S) => string
  verify: (s: S) => { recovered: boolean; reason: string }
}

interface QueueWindow {
  start: number
  waiting: number
  workers: number
  completed: number
}
export const queue: Incident<QueueWindow, 'one' | 'two' | 'three'> = {
  title: 'Drain the order backlog',
  brief: '60 orders are waiting. New orders arrive at 4/s. Each worker can finish 2/s. Clear the waiting line while the shop keeps taking orders.',
  policy: 'Each window lasts 10 seconds. Workers share one queue, jobs cost the same to process, and the downstream service has room for a third worker.',
  control: 'Worker pool',
  actions: [{ value: 'two', label: 'Keep 2 workers' }, { value: 'three', label: 'Run 3 workers' }, { value: 'one', label: 'Run 1 worker' }],
  initial: { start: 60, waiting: 60, workers: 2, completed: 40 },
  columns: ['At start', 'Arrived', 'Finished', 'Still waiting'],
  rows: (s) => [[s.start, 40, s.completed, s.waiting]],
  advance(s, choice) {
    const workers = { one: 1, two: 2, three: 3 }[choice]
    const available = s.waiting + 40
    const completed = Math.min(available, workers * 20)
    return { workers, completed, start: s.waiting, waiting: available - completed }
  },
  summary: (s) => `Capacity ${s.workers * 2} jobs/s · arrivals 4 jobs/s`,
  verify(s) {
    const spare = s.workers * 2 - 4
    if (!s.waiting) {
      const reserve = spare > 0 ? 'The pool has capacity for 2 extra jobs/s if another burst arrives.' : 'Capacity now matches arrivals exactly. Another burst would leave a backlog.'
      return { recovered: true, reason: `The line is empty while 4 orders/s still arrive. ${reserve}` }
    }
    if (spare <= 0) return { recovered: false, reason: spare === 0 ? 'All capacity goes to new arrivals. The backlog cannot shrink at this rate.' : 'Arrivals exceed capacity by 2 jobs/s. The waiting line is growing.' }
    return { recovered: false, reason: `The line is draining at 2 jobs/s. At this rate the remaining ${s.waiting} jobs take ${s.waiting / spare} more seconds.` }
  },
}

interface PartitionWindow {
  end: number[]
  committed: number[]
  priorLag: number
  idle: number
}
export const kafka: Incident<PartitionWindow, 'keep' | 'member' | 'handler'> = {
  title: 'Diagnose consumer lag',
  brief: 'One checkout group reads three partitions. P0 receives 8 orders/s. Its handler commits 5/s. P1 and P2 each receive and commit 2/s. Catch up without skipping orders or changing their order.',
  policy: 'Committed is the next offset the group will resume from. Log end minus committed gives lag. This log has one order per offset. Tracing shows a repeat lookup on P0 that can be cached safely.',
  control: 'Group configuration',
  actions: [{ value: 'keep', label: 'Keep the current configuration' }, { value: 'member', label: 'Add a fourth consumer' }, { value: 'handler', label: 'Cache the lookup on P0 (12/s)' }],
  initial: { end: [160, 95, 80], committed: [100, 95, 80], priorLag: 30, idle: 0 },
  columns: ['Partition', 'Committed', 'Log end', 'Lag'],
  rows: (s) => s.end.map((end, p) => [`P${p}`, s.committed[p], end, end - s.committed[p]]),
  advance(s, choice) {
    const end = s.end.map((offset, p) => offset + (p === 0 ? 80 : 20))
    const hotCapacity = choice === 'handler' ? 120 : 50
    const committed = s.committed.map((offset, p) => Math.min(end[p], offset + (p === 0 ? hotCapacity : 20)))
    return { end, committed, priorLag: s.end[0] - s.committed[0], idle: choice === 'member' ? 1 : 0 }
  },
  summary: (s) => `P0 lag ${s.priorLag} → ${s.end[0] - s.committed[0]} offsets · ${s.idle} idle group members`,
  verify(s) {
    const lag = s.end[0] - s.committed[0]
    if (!lag) return { recovered: true, reason: 'Every committed offset matches its log end while producers are still sending orders. In this run every commit follows processing. For a customer-facing delay target, check event age too.' }
    if (lag < s.priorLag) return { recovered: false, reason: `P0 is catching up. The owner can commit 12/s against 8 arrivals/s, but ${lag} offsets remain.` }
    return { recovered: false, reason: s.idle ? 'The fourth member has no partition to own. P0 still has one handler and its lag keeps growing.' : 'Only P0 falls behind. Its log end advances faster than its committed offset. Inspect the handler before changing the whole group.' }
  },
}

interface RolloutWindow {
  weight: number
  stable: number
  canary: number
  errors: number
  inFlight: number
}
export const canary: Incident<RolloutWindow, 'hold' | 'abort' | 'expand'> = {
  title: 'Roll back the checkout canary',
  brief: '100 new checkouts arrive every 10 seconds. Automatic rollback is off. Decide where to send the next window of traffic, then verify whether customers have recovered.',
  policy: 'Abort when at least 3 canary replies have arrived and its error rate is over 10 percentage points above stable. These small counts make the gate easy to inspect in this exercise.',
  control: 'New checkouts sent to v42',
  actions: [{ value: 'hold', label: 'Keep 10% on v42' }, { value: 'abort', label: 'Roll back to 0%' }, { value: 'expand', label: 'Expand to 50%' }],
  initial: { weight: 10, stable: 90, canary: 10, errors: 4, inFlight: 2 },
  columns: ['Version', 'Replies', 'Errors', 'Error rate'],
  rows: (s) => [
    ['v41', s.stable, 0, '0%'],
    ['v42', s.canary, s.errors, s.canary ? `${Math.round(100 * s.errors / s.canary)}%` : 'No sample'],
    ['All', s.stable + s.canary, s.errors, `${Number((100 * s.errors / (s.stable + s.canary)).toFixed(2))}%`],
  ],
  advance(s, choice) {
    const weight = { hold: 10, abort: 0, expand: 50 }[choice]
    // Two newly routed canary requests finish in the following window, one with an error.
    const inFlight = weight > 0 ? 2 : 0
    const lateErrors = s.inFlight ? 1 : 0
    const errors = weight * 0.4 - (inFlight ? 1 : 0) + lateErrors
    return { weight, stable: 100 - weight, canary: weight - inFlight + s.inFlight, errors, inFlight }
  },
  summary: (s) => `New traffic to v42: ${s.weight}% · v42 requests still in flight: ${s.inFlight}`,
  verify(s) {
    if (s.weight) return { recovered: false, reason: 'New customers are still routed to v42. Its error rate breaches the gate even when the site-wide rate looks small.' }
    if (s.canary) return { recovered: false, reason: 'The routing change took effect. Two earlier v42 requests finished and one failed. Observe another full window to verify the impact has ended.' }
    return { recovered: true, reason: 'All 100 new checkouts reached v41 and succeeded. v42 had no traffic to measure. The rollback mitigated the incident. Its bug still needs a fix.' }
  },
}
