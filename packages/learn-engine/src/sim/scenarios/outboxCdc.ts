import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p, travelTime } from '../types'

/**
 * Outbox and CDC: an order service saves orders in PostgreSQL, and each "order placed" event must reach Kafka,
 * where a search indexer and an email sender read it. Dual write: commit, then publish; a crash in between
 * ("Crashes after a write") or Kafka being down loses the event for good. Outbox: the event is a row in the same
 * transaction, which a relay polls every POLL seconds, publishes, then marks sent. CDC: a connector streams each
 * commit from the WAL and records its position every FLUSH seconds. A relay or connector that dies after
 * publishing, before recording it, publishes again: at least once. The email sender may skip ids it has seen;
 * the search indexer writes by order id, so a repeat changes nothing. While a part is down, events wait.
 */
const [FAST, POLL, FLUSH, RESTART, LIMIT] = [2, 0.5, 1, 1.5, 40]
const CONSUMERS = ['search', 'email']
interface Ev { id: number; t0: number; inKafka: boolean }
interface Batch { rows: Ev[]; pending: number; ok: Ev[] }
interface Consumer { backlog: Ev[]; acc: { t: number }; lat: number[]; seen: Set<number>; done: number; twice: number; skipped: number }
interface S {
  acc: { t: number }; next: number; mode: string; outbox: Ev[]; wal: Ev[]; read: number; saved: number; flushAt: number
  pollAt: number; batch: Batch | null; downUntil: number; crashes: number; lost: number; again: number; restarts: number
  rates: Record<'commits' | 'relayed' | 'queries' | 'events', RateMeter>
  cons: Record<string, Consumer>
}
/** Each event written is a chance to die right after it; a batch of n events counts as up to 4 such chances. */
const dies = (ctx: SimContext, n = 1) => ctx.rand() < 1 - (1 - p(ctx.params, 'crash', 0) / 100) ** Math.min(n, 4)
const consumer = (): Consumer => ({ backlog: [], acc: { t: 0 }, lat: [], seen: new Set(), done: 0, twice: 0, skipped: 0 })
const idle = (s: S, ctx: SimContext) => void ([s.batch, s.pollAt] = [null, ctx.time + POLL])

/** One event on its way into Kafka. An event Kafka already has goes out pink: a repeat. */
function publish(ctx: SimContext, ev: Ev, hops: string[], delay = 0, batch?: Batch) {
  ctx.emit({ hops, color: ev.inKafka ? COLORS.write : COLORS.sync, speed: FAST, delay, dropAt: ctx.failed.has('kafka') ? hops.length - 1 : undefined, meta: { kind: 'pub', ev, batch } })
}
/** The relay or connector died after publishing, before recording it: it restarts from what it last recorded. */
function crash(s: S, ctx: SimContext) {
  Object.assign(s, { restarts: s.restarts + 1, downUntil: ctx.time + RESTART, batch: null, read: s.saved })
  ctx.log('relay', `${s.mode === 'cdc' ? 'connector' : 'relay'} exited after publishing, before recording it; restarting`, 'err')
}
function deliver(s: S, ctx: SimContext, c: string, ev: Ev) {
  if (ctx.failed.has(c) || ctx.failed.has('kafka')) return void s.cons[c].backlog.push(ev)
  ctx.emit({ hops: ['kafka', c], color: COLORS.sync, speed: FAST, meta: { kind: 'deliver', ev, c } })
}
/** The search indexer upserts by order id, so a repeat changes nothing. The email sender sends one more email. */
function handle(s: S, ctx: SimContext, c: string, ev: Ev) {
  const con = s.cons[c]
  if (ctx.failed.has(c)) return void con.backlog.push(ev)
  con.lat = [...con.lat.slice(-9), ctx.time - ev.t0]
  const repeat = con.seen.has(ev.id)
  if (repeat && (c === 'search' || p(ctx.params, 'dedupe', true))) return void con.skipped++
  if (repeat) con.twice++
  con.done++
  con.seen.add(ev.id)
  if (con.seen.size > 3000) con.seen.delete(con.seen.values().next().value!)
}
export const outboxCdc: Scenario<S> = {
  init: () => ({
    acc: { t: 0 }, next: 7001, mode: 'dual', outbox: [], wal: [], read: 0, saved: 0, flushAt: 0, pollAt: 0, batch: null, downUntil: 0,
    crashes: 0, lost: 0, again: 0, restarts: 0, cons: { search: consumer(), email: consumer() },
    rates: { commits: new RateMeter(), relayed: new RateMeter(), queries: new RateMeter(), events: new RateMeter() },
  }),
  tick(s, ctx, dt) {
    const mode = p(ctx.params, 'mode', 'dual')
    if (mode !== s.mode) Object.assign(s, { mode, outbox: [], wal: [], read: 0, saved: 0, batch: null })
    every(s.acc, p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => ctx.emit({ hops: ['shoppers', 'orders', 'db'], color: COLORS.request, speed: FAST, meta: { kind: 'order', id: s.next++ } }))
    if (ctx.failed.has('relay') || ctx.time < s.downUntil) s.batch = null
    else if (mode === 'outbox' && !s.batch && ctx.time >= s.pollAt) {
      // SELECT ... FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT 40
      s.batch = { rows: [], pending: 0, ok: [] }
      ctx.emit({ hops: ['relay', 'db'], color: COLORS.miss, speed: FAST, back: true, meta: { kind: 'poll', batch: s.batch } })
    } else if (mode === 'cdc') {
      // The connector streams new commits from its replication slot, and holds back while Kafka refuses them.
      if (s.read < s.wal.length && !ctx.failed.has('kafka')) publish(ctx, s.wal[s.read++], ['db', 'relay', 'kafka'])
      if (ctx.time >= s.flushAt) {
        s.flushAt = ctx.time + FLUSH
        if (s.read > s.saved && dies(ctx, s.read - s.saved)) crash(s, ctx)
        else while (s.saved < s.read && s.wal[s.saved].inKafka) s.saved++
      }
      if (s.saved > 100) [s.wal, s.read, s.saved] = [s.wal.slice(s.saved), s.read - s.saved, 0]
    }
    for (const [c, con] of Object.entries(s.cons)) {
      if (ctx.failed.has(c) || ctx.failed.has('kafka') || !con.backlog.length) con.acc.t = 0
      else every(con.acc, 10, dt, () => con.backlog.length && deliver(s, ctx, c, con.backlog.shift()!))
    }
  },
  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta ?? {}
    if (m.kind === 'poll' || m.kind === 'mark') s.rates.queries.mark(ctx.time)
    if (m.kind === 'order') {
      // COMMIT: the order, and in outbox mode its event row, in one transaction. CDC finds the order in the WAL.
      const ev: Ev = { id: m.id as number, t0: ctx.time, inKafka: false }
      s.rates.commits.mark(ctx.time)
      if (s.mode !== 'dual') (s.mode === 'outbox' ? s.outbox : s.wal).push(ev)
      const died = dies(ctx)
      if (died) [s.crashes, s.lost] = [s.crashes + 1, s.lost + Number(s.mode === 'dual')]
      ctx.emit({ hops: ['db', 'orders', 'shoppers'], color: died ? COLORS.error : COLORS.hit, speed: FAST, reply: true, dropAt: died ? 1 : undefined })
      if (s.mode === 'dual' && !died) publish(ctx, ev, ['orders', 'kafka'], travelTime(ctx.scene, ['db', 'orders'], FAST))
      if (died) ctx.log('orders', `order ${ev.id} committed, then the process exited${s.mode === 'dual' ? ' before producer.send()' : ''}`, 'err')
    } else if (m.kind === 'poll' && m.batch === s.batch) {
      s.batch!.rows = s.outbox.slice(0, LIMIT)
    } else if (m.kind === 'mark') {
      // UPDATE outbox SET sent_at = now() WHERE id IN (...)
      const sent = new Set(m.rows as Ev[])
      s.outbox = s.outbox.filter((ev) => !sent.has(ev))
      if (m.batch === s.batch) idle(s, ctx)
    } else if (m.kind === 'pub') {
      const [ev, batch] = [m.ev as Ev, m.batch as Batch | undefined]
      if (dropped && s.mode === 'dual' && trip.hops[0] === 'orders') s.lost++
      if (dropped && s.mode === 'cdc' && trip.hops[0] === 'db') s.read = Math.max(s.saved, Math.min(s.read, s.wal.indexOf(ev)))
      if (!dropped) {
        if (ev.inKafka) s.again++
        ev.inKafka = true
        s.rates.events.mark(ctx.time)
        if (trip.hops[0] !== 'orders') s.rates.relayed.mark(ctx.time)
        for (const c of CONSUMERS) deliver(s, ctx, c, ev)
      }
      if (!batch || batch !== s.batch) return
      if (!dropped) batch.ok.push(ev)
      if (--batch.pending > 0) return
      // The whole batch is out. A crash now, before the UPDATE, leaves the rows unsent: they go out again.
      if (dies(ctx, batch.rows.length)) return crash(s, ctx)
      if (!batch.ok.length) return idle(s, ctx)
      ctx.emit({ hops: ['relay', 'db'], color: COLORS.miss, speed: FAST, meta: { kind: 'mark', rows: batch.ok, batch } })
    } else if (m.kind === 'deliver') handle(s, ctx, m.c as string, m.ev as Ev)
  },
  onReturn(s, trip, ctx) {
    const batch = trip.meta?.batch as Batch
    if (trip.meta?.kind !== 'poll' || batch !== s.batch) return
    if (!batch.rows.length) return idle(s, ctx)
    batch.pending = batch.rows.length
    batch.rows.forEach((ev, i) => publish(ctx, ev, ['relay', 'kafka'], i * 0.03, batch))
  },
  stats(s, ctx) {
    const rate = (k: keyof S['rates']) => s.rates[k].rate(ctx.time)
    const perSec = (node: string, label: string, n: number) => ({ node, label, value: num(n), num: n })
    const count = (node: string, label: string, n: number, bad = n < 0) => ({ node, label, value: String(n), num: n, tone: bad ? ('bad' as const) : undefined })
    const lag = (c: string) => {
      const con = s.cons[c], v = Math.max(con.backlog.length ? ctx.time - con.backlog[0].t0 : 0, con.lat.reduce((a, b) => a + b, 0) / (con.lat.length || 1))
      return { node: c, label: 'Lag', value: v ? `${num(v)} s` : '–', num: v, tone: v > 5 ? ('bad' as const) : undefined }
    }
    const waiting = (s.mode === 'outbox' ? s.outbox : s.mode === 'cdc' ? s.wal : []).filter((e) => !e.inKafka).length
    const [search, email] = [s.cons.search, s.cons.email], behind = search.backlog.length + email.backlog.length
    return [
      perSec('orders', 'Orders / s', ctx.flow('orders')), count('orders', 'Crashes after commit', s.crashes), count('orders', 'Events lost', s.lost, s.lost > 0),
      perSec('db', 'Commits / s', rate('commits')), perSec('db', 'Relay queries / s', rate('queries')), count('db', 'Waiting to publish', waiting, waiting > 10),
      perSec('relay', 'Published / s', rate('relayed')), count('relay', 'Sent again', s.again), count('relay', 'Restarts', s.restarts),
      perSec('kafka', 'Events in / s', rate('events')), count('kafka', 'Waiting for consumers', behind, behind > 10),
      count('search', 'Orders indexed', search.done), count('search', 'Missing from search', s.lost, s.lost > 0), lag('search'),
      count('email', 'Emails sent', email.done), count('email', 'Emails sent twice', email.twice, email.twice > 0), count('email', 'Repeats skipped', email.skipped), lag('email'),
    ]
  },
}
