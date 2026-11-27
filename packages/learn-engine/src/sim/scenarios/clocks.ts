import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Clocks and event ordering: three replicas of the orders table, each with its own clock, and last write wins.
 *
 * Each order's status is written twice, 'paid' then (once acknowledged) 'packed', each to a different random
 * replica, which stamps it and copies it to the other two. In true time 'packed' comes GAP ms after 'paid'; the
 * stage plays it slowed down, so both stamps are worked out when the order arrives. Wall clock: the replica's
 * own clock, which the slider sets behind on replica B, and which drifts DRIFT ms/s (far faster than quartz)
 * until NTP pulls it back. A 'packed' stamped lower than its 'paid' is acknowledged, then thrown away everywhere.
 * Lamport: max(own counter, the stamp the service passes on) + 1, and max + 1 on every copy received. Hybrid
 * logical clock, as in CockroachDB: (physical ms, logical counter), never behind any stamp it has seen; a replica
 * whose clock is off from most others by 80% of MAX_OFFSET then shuts itself down.
 */
const NODES = ['replica-a', 'replica-b', 'replica-c']
const DRIFT: Record<string, number> = { 'replica-a': 0.7, 'replica-b': -0.3, 'replica-c': -0.8 }
const [NTP_EVERY, MAX_OFFSET, FAST] = [4, 500, 2]
const GAP = [10, 150]
type Method = 'wall' | 'lamport' | 'hybrid'
/** A timestamp. A wall clock and a Lamport clock use `l` only; a hybrid clock adds the logical counter `c`. */
interface Stamp { l: number; c: number }
interface Replica { drift: number; lamport: number; hlc: Stamp; last: Stamp | null; lost: number; lostAt: number; pulls: [number, number][]; off: boolean }
interface Order { x: string; y: string; s1: Stamp; s2: Stamp; lost: boolean; method: Method }
type Meter = 'orders' | 'acked' | 'failed' | 'syncs'
interface S { acc: { t: number }; nextSync: number; nodes: Record<string, Replica>; rates: Record<Meter, RateMeter> }
const later = (a: Stamp, b: Stamp) => a.l > b.l || (a.l === b.l && a.c > b.c)
const offset = (s: S, ctx: SimContext, id: string) => s.nodes[id].drift - (id === 'replica-b' ? p(ctx.params, 'skew', 0) : 0)
const usable = (s: S, ctx: SimContext, id: string) => !ctx.failed.has(id) && !s.nodes[id].off
const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, '0')
/** A stamp in ms as a time of day: 0 is 12:00:00.000. */
const clock = (l: number) => ((t) => `${pad(t / 3600000)}:${pad((t / 60000) % 60)}:${pad((t / 1000) % 60)}.${pad(t % 1000, 3)}`)((((43200000 + Math.round(l)) % 86400000) + 86400000) % 86400000)

/** A hybrid clock moves to the largest of its last value, its physical clock and any stamp it has been sent. */
function hlc(h: Stamp, pt: number, m?: Stamp): Stamp {
  const l = Math.max(h.l, pt, m?.l ?? -Infinity)
  if (m && l === h.l && l === m.l) return { l, c: Math.max(h.c, m.c) + 1 }
  if (l === h.l) return { l, c: h.c + 1 }
  return m && l === m.l ? { l, c: m.c + 1 } : { l, c: 0 }
}
/** Replica `id` stamps a write at true time `t` (ms). `token` is the stamp the order service passes on. */
function stamp(s: S, ctx: SimContext, id: string, t: number, method: Method, token?: Stamp): Stamp {
  const n = s.nodes[id]
  const pt = Math.round(t + offset(s, ctx, id))
  let out: Stamp = { l: pt, c: 0 }
  if (method === 'lamport') out = { l: (n.lamport = Math.max(n.lamport, token?.l ?? 0) + 1), c: 0 }
  if (method === 'hybrid') {
    out = n.hlc = hlc(n.hlc, pt, token)
    // How far the stamp the service passed on pulled this clock ahead of its own time, kept for 10 s.
    if (token && token.l > pt) n.pulls = [...n.pulls.filter(([at]) => ctx.time - at < 10), [ctx.time, token.l - pt]]
  }
  return (n.last = out)
}
/** The replica that took a write copies it to the other two. A copy with a lower stamp is thrown away (red). */
const replicate = (s: S, ctx: SimContext, from: string, st: Stamp, method: Method, lost: boolean) =>
  NODES.filter((to) => to !== from).forEach((to) => ctx.emit({ hops: [from, to], color: COLORS.sync, speed: FAST, dropAt: lost || !usable(s, ctx, to) ? 1 : undefined, meta: { kind: 'copy', st, method } }))
/** Order service → replica: one write of the status, acknowledged on the way back. */
const write = (s: S, ctx: SimContext, to: string, kind: string, order: Order) =>
  ctx.emit({ hops: ['app', to], color: COLORS.write, backColor: COLORS.hit, speed: FAST, back: true, dropAt: usable(s, ctx, to) ? undefined : 1, meta: { kind, order } })

export const clocks: Scenario<S> = {
  init: () => ({
    acc: { t: 0 }, nextSync: 1, rates: { orders: new RateMeter(), acked: new RateMeter(), failed: new RateMeter(), syncs: new RateMeter() },
    nodes: Object.fromEntries(NODES.map((id) => [id, { drift: 0, lamport: 0, hlc: { l: 0, c: 0 }, last: null, lost: 0, lostAt: -99, pulls: [], off: false }])),
  }),
  tick(s, ctx, dt) {
    const hybrid = p(ctx.params, 'method', 'wall') === 'hybrid'
    for (const id of NODES) {
      s.nodes[id].drift += DRIFT[id] * dt
      // CockroachDB's rule: a node whose clock is off from most of the others by 80% of the max offset shuts down.
      const others = NODES.filter((o) => o !== id && !ctx.failed.has(o))
      const far = others.filter((o) => Math.abs(offset(s, ctx, id) - offset(s, ctx, o)) > 0.8 * MAX_OFFSET).length
      s.nodes[id].off = hybrid && others.length > 0 && far * 2 > others.length
    }
    if (ctx.time >= s.nextSync) {
      s.nextSync = ctx.time + NTP_EVERY
      if (!ctx.failed.has('ntp')) for (const id of NODES) ctx.emit({ hops: ['ntp', id], color: COLORS.dns, speed: FAST, back: true, dropAt: ctx.failed.has(id) ? 1 : undefined, meta: { kind: 'ntp', id } })
    }
    every(s.acc, p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => {
      s.rates.orders.mark(ctx.time)
      ctx.emit({ hops: ['shoppers', 'app'], color: COLORS.request, speed: FAST, meta: { kind: 'order' } })
    })
  },
  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    const o = trip.meta?.order as Order | undefined
    if (kind === 'order') {
      const pool = NODES.filter((id) => usable(s, ctx, id))
      if (!pool.length) return void ctx.emit({ hops: ['app', 'replica-a'], color: COLORS.write, speed: FAST, dropAt: 1, meta: { kind: 'none' } })
      const method = p(ctx.params, 'method', 'wall') as Method
      const x = pool[Math.floor(ctx.rand() * pool.length)]
      const rest = pool.length > 1 ? pool.filter((id) => id !== x) : pool
      const y = rest[Math.floor(ctx.rand() * rest.length)]
      const t1 = ctx.time * 1000
      const s1 = stamp(s, ctx, x, t1, method)
      // The wall clock ignores what the service passes on. The logical clocks start after it.
      const s2 = stamp(s, ctx, y, t1 + GAP[0] + ctx.rand() * (GAP[1] - GAP[0]), method, method === 'wall' ? undefined : s1)
      write(s, ctx, x, 'paid', { x, y, s1, s2, lost: !later(s2, s1), method })
    } else if (dropped && kind !== 'copy' && kind !== 'ntp') {
      s.rates.failed.mark(ctx.time)
    } else if (kind === 'paid' && o) {
      replicate(s, ctx, o.x, o.s1, o.method, false)
    } else if (kind === 'packed' && o) {
      if (o.lost) [s.nodes[o.y].lost, s.nodes[o.y].lostAt] = [s.nodes[o.y].lost + 1, ctx.time]
      replicate(s, ctx, o.y, o.s2, o.method, o.lost)
    } else if (kind === 'copy' && !dropped && trip.meta!.method === p(ctx.params, 'method', 'wall')) {
      // Receiving a copy moves a logical clock forward: Lamport to max + 1, the hybrid clock to the larger value.
      const [n, st] = [s.nodes[trip.hops[1]], trip.meta!.st as Stamp]
      if (trip.meta!.method === 'lamport') n.lamport = Math.max(n.lamport, st.l) + 1
      if (trip.meta!.method === 'hybrid') n.hlc = hlc(n.hlc, Math.round(ctx.time * 1000 + offset(s, ctx, trip.hops[1])), st)
    }
  },
  onReturn(s, trip, ctx) {
    const o = trip.meta?.order as Order | undefined
    if (trip.meta?.kind === 'ntp') {
      s.rates.syncs.mark(ctx.time)
      s.nodes[trip.meta.id as string].drift = (ctx.rand() - 0.5) * 0.6
    } else if (o) {
      s.rates.acked.mark(ctx.time)
      if (trip.meta?.kind === 'paid') write(s, ctx, o.y, 'packed', o)
    }
  },
  stats(s, ctx) {
    const method = p(ctx.params, 'method', 'wall') as Method
    const rate = (m: Meter) => s.rates[m].rate(ctx.time)
    const show = (st: Stamp | null) => (!st ? '–' : method === 'lamport' ? `#${st.l}` : method === 'hybrid' ? `${clock(st.l)} · ${st.c}` : clock(st.l))
    const perSecond = (node: string, label: string, n: number, tone?: 'good' | 'bad') => ({ node, label, value: num(n), num: n, tone: n > 0 ? tone : undefined })
    const worst = Math.max(...NODES.map((id) => Math.abs(offset(s, ctx, id))))
    return [
      perSecond('app', 'Orders / s', rate('orders')),
      perSecond('app', 'Writes acknowledged / s', rate('acked'), 'good'),
      perSecond('app', 'Failed writes / s', rate('failed'), 'bad'),
      ...NODES.flatMap((id): Stat[] => {
        const [n, off, down] = [s.nodes[id], offset(s, ctx, id), ctx.failed.has(id)]
        const ahead = method === 'hybrid' && !n.off && !down ? Math.round(Math.max(0, ...n.pulls.filter(([at]) => ctx.time - at < 10).map(([, ms]) => ms))) : 0
        // A replica that shut itself down says so next to the offset that made it stop.
        const value = `${off >= 0 ? '+' : '-'}${num(Math.abs(off))} ms${n.off && !down ? ' · shut down' : ''}`
        return [
          { node: id, label: 'Clock offset', value, num: Math.round(off * 10) / 10, tone: Math.abs(off) > 20 ? 'bad' : 'neutral' },
          { node: id, label: 'Writes lost to skew', value: String(n.lost), num: n.lost, tone: ctx.time - n.lostAt < 10 ? 'bad' : 'neutral' },
          { node: id, label: 'Latest stamp', value: show(n.last) },
          { node: id, label: 'HLC ahead of its clock', value: method === 'hybrid' ? `${ahead} ms` : '–', num: ahead },
        ]
      }),
      perSecond('ntp', 'Syncs / s', rate('syncs')),
      { node: 'ntp', label: 'Largest clock offset', value: `${num(worst)} ms`, num: worst, tone: worst > 20 ? 'bad' : 'neutral' },
    ]
  },
}
