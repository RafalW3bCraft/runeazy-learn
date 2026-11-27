import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Multi-region: one shop in two regions, Virginia (us) and Frankfurt (eu), each with an app and a database.
 * Customers on each continent place "Orders per second" orders, and DNS sends them to their own region. Every
 * order also lowers the stock count of one of PRODUCTS products. "Writes go to" decides where it is written:
 * - nearest: in the region that took it. The customer is answered at once, and the write is copied to the
 *   other region "Replication lag" later. A copy that finds its item changed here in the meantime is a
 *   conflict: two updates that never saw each other. Last writer wins keeps the later one.
 * - home: each product's stock has a home region (odd ones Frankfurt, even ones Virginia), and only the home
 *   region writes it. An order for a product homed far away is forwarded across the ocean.
 * - sync: the write waits until both databases have it: one ocean round trip more, nothing left to copy, and
 *   with only two regions no write at all while either is down.
 * Answer times are worked out in ms from the distances (NEAR, FAR, LOCAL, RTT); packets only show the path.
 * A region is down when its app or its database is. Its customers' orders fail for FAILOVER seconds (health
 * checks plus DNS), then go to the other region. Copies a down region still owes stay there until it is back.
 */
type R = 'us' | 'eu'
const REGIONS: R[] = ['us', 'eu']
const OTHER: Record<R, R> = { us: 'eu', eu: 'us' }
const [CUST, APP, DB] = [{ us: 'custUs', eu: 'custEu' }, { us: 'appUs', eu: 'appEu' }, { us: 'dbUs', eu: 'dbEu' }]
const PRODUCTS = 20
const FAILOVER = 6
/** Round trips in ms: customer to a region on the same continent, to one across the ocean, a local write, region to region. */
const [NEAR, FAR, LOCAL, RTT] = [20, 110, 10, 90]
/** Packet speeds, and the seconds a copy spends crossing the stage between the databases. */
const [FAST, DB_SPEED, COPY_SPEED, COPY_TRAVEL] = [2, 3, 4, 0.5]

interface Version { ts: number; base: number }
interface Copy { item: number; v: Version; due: number; sent: boolean }
interface Order { r: R; at: R; item: number; w?: R; sync?: boolean; wait?: number; failed?: boolean }
type Recent = [t: number, ms: number][]
/** Per region: each database's version of every product's stock count, and the writes it still has to copy. */
interface S {
  acc: Record<R, { t: number }>
  stock: Record<R, Version[]>
  out: Record<R, Copy[]>
  downSince: Record<R, number | null>
  conflicts: Record<R, number>
  /** Recent answer times per customer region, and write waits per app. */
  answers: Record<R, Recent>
  waits: Record<R, Recent>
  meters: Record<string, RateMeter>
}

const down = (ctx: SimContext, r: R) => ctx.failed.has(APP[r]) || ctx.failed.has(DB[r])
const tookOver = (s: S, ctx: SimContext, r: R) => down(ctx, r) && !down(ctx, OTHER[r]) && ctx.time - (s.downSince[r] ?? ctx.time) >= FAILOVER
const meter = (s: S, name: string) => (s.meters[name] ??= new RateMeter())
const average = (list: Recent, now: number) => {
  while (list.length && now - list[0][0] > 3) list.shift()
  return list.length ? list.reduce((sum, [, ms]) => sum + ms, 0) / list.length : null
}

function fail(s: S, ctx: SimContext, o: Order) {
  o.failed = true
  meter(s, `failed-${o.r}`).mark(ctx.time)
  ctx.emit({ hops: [APP[o.at], CUST[o.r]], color: COLORS.error, speed: FAST, reply: true })
}

function placeOrder(s: S, ctx: SimContext, r: R) {
  meter(s, `orders-${r}`).mark(ctx.time)
  const at = !down(ctx, r) ? r : tookOver(s, ctx, r) ? OTHER[r] : null
  if (at) return ctx.emit({ hops: [CUST[r], APP[at]], color: COLORS.request, speed: FAST, meta: { kind: 'order', o: { r, at, item: Math.floor(ctx.rand() * PRODUCTS) } } })
  // DNS still sends the customers to their region, which is down: the order fails where the region broke.
  meter(s, `failed-${r}`).mark(ctx.time)
  const hops = ctx.failed.has(APP[r]) ? [CUST[r], APP[r]] : [CUST[r], APP[r], DB[r]]
  ctx.emit({ hops, color: COLORS.request, speed: FAST, dropAt: hops.length - 1 })
}

function write(s: S, ctx: SimContext, o: Order) {
  if (down(ctx, o.at)) return fail(s, ctx, o)
  const mode = p(ctx.params, 'writes', 'nearest')
  const home: R = o.item % 2 ? 'eu' : 'us'
  // A home region that is down hands its items to the other region once failover is done.
  const w = mode !== 'home' ? o.at : !down(ctx, home) ? home : tookOver(s, ctx, home) ? OTHER[home] : null
  if (!w) return fail(s, ctx, o)
  Object.assign(o, { w, sync: mode === 'sync' })
  const hops = o.sync ? [APP[o.at], DB[o.at], DB[OTHER[o.at]]] : w === o.at ? [APP[o.at], DB[w]] : [APP[o.at], APP[w], DB[w]]
  o.wait = LOCAL + (hops.length === 3 ? RTT : 0)
  if (w !== o.at) meter(s, `forwarded-${o.at}`).mark(ctx.time)
  ctx.emit({ hops, color: COLORS.write, speed: DB_SPEED, back: true, dropAt: o.sync && down(ctx, OTHER[o.at]) ? 2 : undefined, meta: { kind: 'write', o } })
}

function apply(s: S, ctx: SimContext, o: Order) {
  const w = o.w!
  if (down(ctx, w) || (o.sync && down(ctx, OTHER[w]))) return fail(s, ctx, o)
  const v = { ts: ctx.time + ctx.rand() * 1e-6, base: s.stock[w][o.item].ts }
  s.stock[w][o.item] = v
  meter(s, `writes-${w}`).mark(ctx.time)
  if (o.sync) return void (s.stock[OTHER[w]][o.item] = v)
  // Copies keep their order, also when the lag is shortened.
  const due = Math.max(s.out[w].at(-1)?.due ?? 0, ctx.time + p(ctx.params, 'lag', 1) - COPY_TRAVEL)
  s.out[w].push({ item: o.item, v, due, sent: false })
}

/** A copy reaches the other database. Last writer wins: the later timestamp stays. */
function receive(s: S, ctx: SimContext, c: Copy, from: R) {
  const to = OTHER[from]
  if (down(ctx, to)) return void (c.sent = false)
  s.out[from] = s.out[from].filter((x) => x !== c)
  const cur = s.stock[to][c.item]
  if (cur.ts === c.v.ts) return
  // The item was changed here after the version the copy was built on: two updates that never saw each other.
  if (cur.ts !== c.v.base) {
    s.conflicts[to]++
    meter(s, `conflicts-${to}`).mark(ctx.time)
  }
  if (c.v.ts > cur.ts) s.stock[to][c.item] = c.v
}

const both = <T>(f: () => T): Record<R, T> => ({ us: f(), eu: f() })

export const multiRegion: Scenario<S> = {
  init: () => ({
    acc: both(() => ({ t: 0 })),
    stock: both(() => Array.from({ length: PRODUCTS }, () => ({ ts: 0, base: -1 }))),
    out: both((): Copy[] => []),
    downSince: both((): number | null => null),
    conflicts: both(() => 0),
    answers: both((): Recent => []),
    waits: both((): Recent => []),
    meters: {},
  }),

  tick(s, ctx, dt) {
    for (const r of REGIONS) s.downSince[r] = down(ctx, r) ? (s.downSince[r] ?? ctx.time) : null
    for (const r of REGIONS) every(s.acc[r], p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => placeOrder(s, ctx, r))
    // Copies leave in order once due, and only while both regions are up.
    for (const r of REGIONS) {
      if (down(ctx, r) || down(ctx, OTHER[r])) continue
      let n = 0
      for (const c of s.out[r]) {
        if (c.due > ctx.time || n >= 30) break
        if (c.sent) continue
        c.sent = true
        ctx.emit({ hops: [DB[r], DB[OTHER[r]]], color: COLORS.sync, speed: COPY_SPEED, delay: 0.04 * n++, meta: { kind: 'copy', c, from: r } })
      }
    }
  },

  onArrive(s, trip, ctx, dropped) {
    const { kind, o, c, from } = trip.meta ?? {}
    if (kind === 'copy') receive(s, ctx, c as Copy, from as R)
    else if (kind === 'order') write(s, ctx, o as Order)
    else if (kind === 'write') (dropped ? fail : apply)(s, ctx, o as Order)
  },

  onReturn(s, trip, ctx) {
    const o = trip.meta?.o as Order
    if (trip.meta?.kind !== 'write' || o.failed) return
    s.answers[o.r].push([ctx.time, (o.at === o.r ? NEAR : FAR) + o.wait!])
    s.waits[o.at].push([ctx.time, o.wait!])
    meter(s, `answered-${o.at}`).mark(ctx.time)
    ctx.emit({ hops: [APP[o.at], CUST[o.r]], color: COLORS.hit, speed: FAST, reply: true })
  },

  stats(s, ctx) {
    const rate = (name: string) => meter(s, name).rate(ctx.time)
    const ms = (n: number | null) => (n === null ? '–' : `${Math.round(n)} ms`)
    const count = (node: string, label: string, n: number, bad: boolean): Stat => ({ node, label, value: num(n), num: n, tone: bad ? 'bad' : 'neutral' })
    return REGIONS.flatMap((r): Stat[] => {
      const o = OTHER[r]
      const [answer, wait] = [average(s.answers[r], ctx.time), average(s.waits[r], ctx.time)]
      const left = Math.ceil(FAILOVER - (ctx.time - (s.downSince[r] ?? ctx.time)))
      const status = !down(ctx, r) ? (tookOver(s, ctx, o) ? 'up, serving both' : 'up') : tookOver(s, ctx, r) ? 'down, failed over' : `down, failover in ${left} s`
      const missing = down(ctx, o) ? s.out[o].length : 0
      return [
        count(CUST[r], 'Orders / s', rate(`orders-${r}`), false),
        { node: CUST[r], label: 'Answer time', value: ms(answer), num: answer ?? 0, tone: (answer ?? 0) > 100 ? 'bad' : 'neutral' },
        count(CUST[r], 'Failed / s', rate(`failed-${r}`), rate(`failed-${r}`) > 0),
        { node: APP[r], label: 'Region', value: status, tone: down(ctx, r) ? 'bad' : 'good' },
        count(APP[r], 'Answered / s', rate(`answered-${r}`), false),
        { node: APP[r], label: 'Write wait', value: ms(wait), num: wait ?? 0 },
        count(APP[r], 'Forwarded / s', rate(`forwarded-${r}`), false),
        count(DB[r], 'Writes / s', rate(`writes-${r}`), false),
        count(DB[r], 'Not yet copied', s.out[r].length, down(ctx, r) && s.out[r].length > 0),
        count(DB[r], 'Orders missing here', missing, missing > 0),
        count(DB[r], 'Conflicts', s.conflicts[r], rate(`conflicts-${r}`) > 0),
      ]
    })
  },
}
