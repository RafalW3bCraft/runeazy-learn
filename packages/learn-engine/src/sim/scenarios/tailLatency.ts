import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, every, num, p, pct } from '../types'

/**
 * Tail latency: the shop's search front end asks every shard of the search index for its part of each answer.
 *
 * "Shards per search" shard servers hold the index, one shard each, spread evenly over four racks. Each server
 * also holds a copy of the next shard, which lives in the next rack. A search calls every shard once and is
 * answered when the slowest call is back, or after DEADLINE ms with whatever has come back (incomplete results).
 *
 * A shard server works on one call at a time, for SERVICE ms, and calls wait in line. Now and then it stops for
 * a pause of about a second (a garbage-collection pause): "Time a server is paused" is the share of time each
 * server spends paused, and the pauses of different servers are independent. A call that arrives during a pause
 * waits for it to end. A rack that is down answers nothing.
 *
 * Hedged requests: if a call has no answer after the hedge delay, the front end sends a copy to the other
 * server that holds the shard and takes whichever answer comes first. The delay is the 95th percentile of the
 * first-copy call times of the last P95_WINDOW seconds (60 ms until there are 50 of them), or 0 ("Both copies
 * at once"). The losing copy is not cancelled: its server still does it.
 * Each drawn packet to a rack stands for all the calls to that rack's shards in one search.
 */
const RACKS = ['rack-a', 'rack-b', 'rack-c', 'rack-d']
/** Milliseconds for one call and for one pause (anywhere in the range), the front end's deadline, and "slow". */
const [SERVICE, PAUSE, DEADLINE, SLOW] = [[30, 70], [400, 1000], 1000, 200]
/** Seconds of history behind every number and behind the p95 hedge delay, and packet speed. */
const [WINDOW, P95_WINDOW, FAST] = [30, 5, 4]

interface Server { freeAt: number; pauseStart: number; pauseEnd: number; share: number }
interface Job { left: number; start: number; total: number; color: string }
/** `firsts`: recent first-copy call times, for the p95 hedge delay. */
interface S { acc: { t: number }; servers: Server[]; firsts: { t: number; ms: number }[]; searches: { t: number; ms: number }[]; calls: { t: number; ms: number; rack: number }[]; hedges: { t: number; n: number; of: number }[] }
const between = (ctx: SimContext, [lo, hi]: number[]) => lo + (hi - lo) * ctx.rand()
const pctl = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(q * xs.length) - 1)] ?? 0
const ms = (n: number) => (n >= 1000 ? `${num(n / 1000, 2)} s` : `${Math.round(n)} ms`)

/** Plan this server's next pause, starting no earlier than `from` (seconds). */
function plan(sv: Server, from: number, share: number, ctx: SimContext) {
  const len = between(ctx, PAUSE) / 1000
  sv.share = share
  sv.pauseStart = from + (share > 0 ? (-Math.log(1 - ctx.rand()) * len * (1 - share)) / share : Infinity)
  sv.pauseEnd = sv.pauseStart + len
}

/** A call reaches a shard server at time t (seconds): put it in line and return how long it takes, in ms. */
function book(sv: Server, t: number, ctx: SimContext) {
  let start = Math.max(t, sv.freeAt)
  while (start >= sv.pauseStart) {
    if (start < sv.pauseEnd) start = sv.pauseEnd
    else plan(sv, sv.pauseEnd, sv.share, ctx)
  }
  sv.freeAt = start + between(ctx, SERVICE) / 1000
  return (sv.freeAt - t) * 1000
}

/** Every rack has answered or been given up on: the customer gets the answer, never before the search time is up. */
const finish = (job: Job, ctx: SimContext) =>
  ctx.emit({ hops: ['front', 'client'], color: job.color, speed: FAST, reply: true, delay: Math.max(0, job.start + job.total / 1000 - ctx.time) })

function search(s: S, ctx: SimContext) {
  const n = s.servers.length
  const mode = p(ctx.params, 'hedge', 'off')
  const delay = mode === 'off' ? Infinity : mode === 'both' ? 0 : s.firsts.length < 50 ? 60 : pctl(s.firsts.map((c) => c.ms), 0.95)
  const down = (r: number) => ctx.failed.has(RACKS[r % 4])
  /** When all of each rack's shards have answered, through either copy (ms). */
  const done = [0, 0, 0, 0]
  const hedged = [0, 0, 0, 0]
  let hedges = 0
  // Every first copy goes out now. Hedged copies go out later, so they join the line behind them.
  const firsts = s.servers.map((sv, k) => (down(k) ? Infinity : book(sv, ctx.time, ctx)))
  firsts.forEach((l1, k) => {
    const r = k % 4
    if (l1 < Infinity) s.calls.push({ t: ctx.time, ms: l1, rack: r }), s.firsts.push({ t: ctx.time, ms: l1 })
    let best = l1
    if (l1 > delay) {
      hedges++
      hedged[r] = 1
      const l2 = down(k + 1) ? Infinity : book(s.servers[(k + 1) % n], ctx.time + delay / 1000, ctx)
      if (l2 < Infinity) s.calls.push({ t: ctx.time, ms: l2, rack: (k + 1) % 4 })
      best = Math.min(l1, delay + l2)
    }
    done[r] = Math.max(done[r], best)
  })
  s.hedges.push({ t: ctx.time, n: hedges, of: n })
  const slowest = Math.max(...done)
  const total = Math.min(slowest, DEADLINE) + 2
  s.searches.push({ t: ctx.time, ms: total })
  // Drawn: a call to each rack, a hedged copy to the next rack, each rack's answer once all its shards have
  // answered (from the next rack if this one is down), and the customer's answer once every rack has.
  const job: Job = { left: 0, start: ctx.time, total, color: slowest >= DEADLINE ? COLORS.error : total >= SLOW ? COLORS.miss : COLORS.hit }
  RACKS.forEach((id, r) => {
    const next = RACKS[(r + 1) % 4]
    const via = done[r] >= DEADLINE ? null : down(r) ? next : id
    if (via) job.left++
    const answer = { job, ms: done[r], via }
    ctx.emit({ hops: ['front', id], color: COLORS.request, speed: FAST, dropAt: down(r) ? 1 : undefined, meta: via === id ? answer : undefined })
    if (hedged[r]) ctx.emit({ hops: ['front', next], color: COLORS.sync, speed: FAST, delay: delay / 1000, dropAt: down(r + 1) ? 1 : undefined, meta: via === next ? { ...answer, ms: answer.ms - delay } : undefined })
  })
  if (!job.left) finish(job, ctx)
}

export const tailLatency: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, servers: [], searches: [], calls: [], firsts: [], hedges: [] }),

  tick(s, ctx, dt) {
    const n = p(ctx.params, 'fanout', 20)
    const share = p(ctx.params, 'pause', 0.5) / 100
    while (s.servers.length < n) s.servers.push({ freeAt: 0, pauseStart: 0, pauseEnd: 0, share: -1 })
    s.servers.length = n
    // New servers, and a new pause setting, start from now. A server that is paused finishes its pause first.
    for (const sv of s.servers) if (sv.share !== share && ctx.time >= sv.pauseEnd) plan(sv, ctx.time, share, ctx)
    for (const list of [s.searches, s.calls, s.hedges]) while (list.length && list[0].t < ctx.time - WINDOW) list.shift()
    while (s.firsts.length && s.firsts[0].t < ctx.time - P95_WINDOW) s.firsts.shift()
    every(s.acc, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => ctx.emit({ hops: ['client', 'front'], color: COLORS.request, speed: FAST, meta: { search: true } }))
  },

  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta as { search?: true; job?: Job; ms: number; via: string; back?: true } | undefined
    if (m?.search) return search(s, ctx)
    if (!m?.job || dropped) return
    // A rack's answer leaves when its slowest shard has answered, and the customer's when the last rack's is in.
    if (!m.back) return ctx.emit({ hops: [m.via, 'front'], color: m.ms >= SLOW ? COLORS.miss : COLORS.hit, speed: FAST, reply: true, delay: m.ms / 1000, meta: { ...m, back: true } })
    if (--m.job.left === 0) finish(m.job, ctx)
  },

  stats(s, ctx) {
    const times = s.searches.map((x) => x.ms)
    const time = (node: string, label: string, xs: number[], q: number, v = pctl(xs, q)): Stat =>
      ({ node, label, value: xs.length ? ms(v) : '–', num: Math.round(v), tone: v >= SLOW ? 'bad' : 'neutral' })
    const slow = times.length ? times.filter((x) => x >= SLOW).length / times.length : 0
    const sent = s.hedges.reduce((a, h) => a + h.of, 0)
    const extra = sent ? s.hedges.reduce((a, h) => a + h.n, 0) / sent : 0
    return [
      time('front', 'Search time p50', times, 0.5),
      time('front', 'Search time p99', times, 0.99),
      time('front', 'Search time p99.9', times, 0.999),
      { node: 'front', label: 'Searches over 200 ms', value: pct(slow), num: Math.round(slow * 100), tone: slow >= 0.05 ? 'bad' : 'neutral' },
      { node: 'front', label: 'Extra calls from hedging', value: pct(extra), num: Math.round(extra * 100), tone: extra > 0.2 ? 'bad' : 'neutral' },
      ...RACKS.flatMap((id, r): Stat[] => {
        const calls = s.calls.filter((c) => c.rack === r).map((c) => c.ms)
        const mine = s.servers.filter((_, k) => k % 4 === r)
        const paused = mine.filter((sv) => sv.pauseStart <= ctx.time && ctx.time < sv.pauseEnd).length
        const down = ctx.failed.has(id)
        const rate = calls.length / Math.min(WINDOW, Math.max(1, ctx.time))
        return [
          { node: id, label: 'Calls / s', value: num(rate), num: rate },
          time(id, 'Call time p50', calls, 0.5),
          time(id, 'Call time p99', calls, 0.99),
          { node: id, label: 'Servers paused now', value: down ? 'down' : `${paused} of ${mine.length}`, num: paused, tone: paused || down ? 'bad' : 'neutral' },
        ]
      }),
    ]
  },
}
