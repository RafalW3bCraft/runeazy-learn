import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Event sourcing and CQRS: the shop keeps the stock of its 12 best sellers as event streams in EventStoreDB
 * (stock-kettle-42 and so on), not as a number in a row. A stream's state is what you get by replaying its events:
 * StockReceived adds units, StockReserved takes one. Shoppers send ReserveStock commands; one product in three is
 * the kettle, so its stream is hot and long (1,107 events at the start).
 *
 * Write side. A command handler loads the stream (from its latest snapshot when snapshots are on, so it reads only
 * the events after it), decides, and appends one event with the version it loaded as the expected version. If
 * another append got in first, EventStoreDB refuses with WrongExpectedVersion and the handler reloads and tries
 * again (up to 5 times). With "no version check" it appends with ExpectedVersion.Any: two handlers that both saw
 * the last unit both sell it, and the stock goes below 0 (Oversold). With "one writer per product" the owner keeps
 * the stream's state in memory, as LMAX does, so it reads nothing and never conflicts. A handler writes a snapshot
 * when it had to replay at least N events. A sold-out product gets 4 more units from the warehouse a second later.
 *
 * Read side. A projector follows $all with a catch-up subscription and keeps two read models: the stock_levels
 * table in PostgreSQL and the products_v1 index in Elasticsearch, each with its own checkpoint and each applying
 * at most "Projector speed" events a second. After a successful checkout the shopper's page reads the product back
 * from the query API (PostgreSQL): if the projection has not yet applied that event, the read is stale. Other
 * shoppers search (Elasticsearch). "Rebuild search view" replays all of $all from position 0 into products_v2 in
 * bulk, 2,000 events a second, while products_v1 keeps serving; once it has caught up the alias moves to it.
 */
const [FAST, NEAR, PROJ] = [3, 6, 3] // shopper legs, handler <-> EventStoreDB (same rack), projector legs
const HISTORY = 34000 // events in $all before the stage starts: the other 388 products, carts and orders
const [RESTOCK, RESTOCK_AFTER, MAX_TRIES] = [4, 1, 5]
const [BATCH_EVERY, REBUILD_BATCH, REBUILD_EVERY] = [0.2, 500, 0.25]
const SKUS = ['kettle-42', 'toaster-17', 'mug-08', 'teapot-23', 'grinder-31', 'scale-12', 'jar-05', 'tray-19', 'whisk-27', 'spoon-03', 'lamp-36', 'clock-44']
const START_VER = [1107, 846, 712, 655, 590, 533, 488, 451, 402, 377, 341, 318]
const START_STOCK = [3, 2, 4, 3, 4, 2, 3, 4, 2, 3, 4, 3]
const SNAP_BEHIND = [37, 82, 15, 60, 91, 24, 70, 8, 55, 43, 66, 12]
/** Popularity: the kettle sells twice as often as the toaster, three times as often as the mugs. */
const WEIGHTS = SKUS.map((_, i) => 1 / (i + 1))
const WEIGHT_SUM = WEIGHTS.reduce((a, b) => a + b, 0)

interface Stream { ver: number; stock: number; snap: number; pend: number; pendDelta: number; inflight: number; queue: Cmd[]; restocking: boolean }
interface Cmd { id: number; k: number; tries: number; order: number }
interface Ev { pos: number; k: number; t: number; type: string }
interface View { applied: number; read: number; tokens: number; acc: { t: number }; lat: number[]; pauseUntil: number; warnAt: number }
interface Rebuild { applied: number; read: number; acc: { t: number }; started: number; done: number | null }
/** Events per second, for counts that come in batches. */
class SumMeter {
  private xs: { t: number; n: number }[] = []
  add(t: number, n: number) { this.xs.push({ t, n }) }
  rate(now: number, window = 3) {
    this.xs = this.xs.filter((x) => now - x.t <= window)
    return this.xs.reduce((a, x) => a + x.n, 0) / window
  }
}
interface S {
  acc: { t: number }; qacc: { t: number }; next: number; order: number
  streams: Stream[]; log: Ev[]; logBase: number; total: number
  pg: View; es: View; rb: Rebuild | null; rbWas: boolean; alias: string
  reads: number[]; replayMs: number[]; reloads: { t: number; stale: boolean }[]; restocks: { k: number; at: number }[]
  oversold: number; mode: string; logLoadAt: number
  m: Record<'sent' | 'appended' | 'conflicts' | 'errors' | 'queries' | 'failedQ' | 'snapshots', RateMeter>
  applied: SumMeter; replayed: SumMeter
}

const stream = (k: number) => `stock-${SKUS[k]}`
const commas = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const esdb = (ctx: SimContext, level: string, text: string, tone: 'info' | 'warn' | 'err' | 'ok' = 'info') =>
  ctx.log('store', `[ 1,14,${clock(ctx.time)}.${String(Math.floor((ctx.time % 1) * 1000)).padStart(3, '0')},${level}] ${text}`, tone)
const snapEvery = (ctx: SimContext) => {
  const v = p(ctx.params, 'snapshot', '100')
  return v === 'off' ? 0 : Number(v)
}
const view = (): View => ({ applied: HISTORY, read: HISTORY, tokens: 0, acc: { t: 0 }, lat: [], pauseUntil: 0, warnAt: 0 })
const evAt = (s: S, pos: number) => s.log[pos - s.logBase]

function pick(ctx: SimContext) {
  let r = ctx.rand() * WEIGHT_SUM
  for (let k = 0; k < WEIGHTS.length; k++) if ((r -= WEIGHTS[k]) < 0) return k
  return 0
}

/** A command reaches a handler. With one writer per product it waits behind that product's command in progress. */
function start(s: S, ctx: SimContext, cmd: Cmd) {
  const st = s.streams[cmd.k]
  if (s.mode === 'single' && st.inflight > 0) return void st.queue.push(cmd)
  st.inflight++
  load(s, ctx, cmd)
}
function release(s: S, ctx: SimContext, k: number) {
  const st = s.streams[k]
  st.inflight = Math.max(0, st.inflight - 1)
  if (st.queue.length && (s.mode !== 'single' || st.inflight === 0)) start(s, ctx, st.queue.shift()!)
}
function load(s: S, ctx: SimContext, cmd: Cmd) {
  if (s.mode === 'single') {
    // The owner holds the stream's state in memory: no read, and it knows every append it has in flight.
    s.reads = [...s.reads.slice(-9), 0]
    s.replayMs = [...s.replayMs.slice(-9), 0]
    const st = s.streams[cmd.k]
    return decide(s, ctx, cmd, st.ver + st.pend, st.stock + st.pendDelta)
  }
  ctx.emit({
    hops: ['cmd', 'store'], color: cmd.tries > 0 ? COLORS.miss : COLORS.request, back: true, backColor: COLORS.hit, speed: NEAR,
    dropAt: ctx.failed.has('store') ? 1 : undefined, meta: { kind: 'load', cmd },
  })
}
function decide(s: S, ctx: SimContext, cmd: Cmd, ver: number, stock: number) {
  const st = s.streams[cmd.k]
  if (stock < 1) {
    ctx.log('cmd', `ReserveStock ${SKUS[cmd.k]} order=${cmd.order}: rejected, sold out (stream at version ${ver})`, 'warn')
    reply(ctx, cmd, 409)
    return release(s, ctx, cmd.k)
  }
  st.pend++
  st.pendDelta--
  const expected = s.mode === 'none' ? -2 : ver
  ctx.emit({
    hops: ['cmd', 'store'], color: COLORS.write, back: true, backColor: COLORS.hit, speed: NEAR,
    dropAt: ctx.failed.has('store') ? 1 : undefined, meta: { kind: 'append', cmd, expected },
  })
}
function reply(ctx: SimContext, cmd: Cmd, status: number, pos?: number) {
  const color = status === 201 ? COLORS.hit : status === 409 ? COLORS.miss : COLORS.error
  ctx.emit({ hops: ['cmd', 'shoppers'], color, speed: FAST, reply: true, meta: { kind: 'reply', k: cmd.k, status, pos } })
}
function append(s: S, ctx: SimContext, k: number, type: string, delta: number) {
  const st = s.streams[k]
  st.ver++
  st.stock += delta
  const pos = s.total++
  s.log.push({ pos, k, t: ctx.time, type })
  s.m.appended.mark(ctx.time)
  if (st.stock <= 0 && !st.restocking) {
    st.restocking = true
    s.restocks.push({ k, at: ctx.time + RESTOCK_AFTER })
  }
  return pos
}

/** One read model's catch-up subscription: read the next events after its checkpoint, at most `speed` a second. */
function project(s: S, ctx: SimContext, id: 'pg' | 'es', dt: number) {
  const v = s[id]
  const speed = p(ctx.params, 'speed', 20)
  if (ctx.failed.has('store') || ctx.failed.has('proj') || ctx.time < v.pauseUntil) return void ((v.tokens = 0), (v.acc.t = 0))
  v.tokens = Math.min(Math.max(speed, 1), v.tokens + speed * dt)
  every(v.acc, 1 / BATCH_EVERY, dt, () => {
    const n = Math.min(Math.floor(v.tokens), s.total - v.read)
    if (n < 1) return
    v.tokens -= n
    ctx.emit({ hops: ['store', 'proj', id], color: COLORS.sync, speed: PROJ, dropAt: ctx.failed.has(id) ? 2 : undefined, meta: { kind: 'proj', id, from: v.read, to: v.read + n } })
    v.read += n
  })
  const behind = s.total - v.applied
  if (behind > 15 && ctx.time >= v.warnAt) {
    v.warnAt = ctx.time + 5
    ctx.log('proj', `${id === 'pg' ? 'stock_levels' : s.alias === 'products_v2' ? 'products_v2' : 'products_v1'}: ${behind} events behind $all, checkpoint ${v.applied}, applying ${speed} events/s`, 'warn')
  }
}

export const eventSourcing: Scenario<S> = {
  init: () => ({
    acc: { t: 0 }, qacc: { t: 0 }, next: 1, order: 9101,
    streams: SKUS.map((_, k) => ({ ver: START_VER[k], stock: START_STOCK[k], snap: START_VER[k] - SNAP_BEHIND[k], pend: 0, pendDelta: 0, inflight: 0, queue: [], restocking: false })),
    log: [], logBase: HISTORY, total: HISTORY,
    pg: view(), es: view(), rb: null, rbWas: false, alias: 'products_v1',
    reads: [], replayMs: [], reloads: [], restocks: [], oversold: 0, mode: 'check', logLoadAt: 0,
    m: { sent: new RateMeter(), appended: new RateMeter(), conflicts: new RateMeter(), errors: new RateMeter(), queries: new RateMeter(), failedQ: new RateMeter(), snapshots: new RateMeter() },
    applied: new SumMeter(), replayed: new SumMeter(),
  }),

  tick(s, ctx, dt) {
    const mode = p(ctx.params, 'writers', 'check')
    if (mode !== s.mode) {
      s.mode = mode
      ctx.log('cmd', `concurrency mode: ${mode === 'single' ? 'one writer per product, state in memory' : mode === 'check' ? 'any handler, expectedRevision = loaded revision' : 'any handler, expectedRevision = ANY'}`, 'info')
      // Commands that waited for their product's writer may all go now.
      if (mode !== 'single') {
        for (const st of s.streams) while (st.queue.length) start(s, ctx, st.queue.shift()!)
      }
    }
    every(s.acc, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => {
      s.m.sent.mark(ctx.time)
      const cmd: Cmd = { id: s.next++, k: pick(ctx), tries: 0, order: s.order++ }
      ctx.emit({ hops: ['shoppers', 'cmd'], color: COLORS.request, speed: FAST, meta: { kind: 'cmd', cmd } })
    })
    every(s.qacc, 1 * ctx.traffic, dt, () => {
      ctx.emit({ hops: ['shoppers', 'query', 'es'], color: COLORS.request, back: true, backColor: COLORS.hit, speed: FAST, dropAt: ctx.failed.has('es') ? 2 : undefined, meta: { kind: 'search' } })
    })
    // The warehouse refills a sold-out product: a StockReceived event, appended by the stock service.
    for (const r of s.restocks.filter((x) => x.at <= ctx.time)) {
      s.restocks.splice(s.restocks.indexOf(r), 1)
      if (ctx.failed.has('store')) { s.restocks.push({ k: r.k, at: ctx.time + 1 }); continue }
      const st = s.streams[r.k]
      st.pend++
      st.pendDelta += RESTOCK
      ctx.emit({ hops: ['cmd', 'store'], color: COLORS.write, speed: NEAR, meta: { kind: 'restock', k: r.k } })
    }
    project(s, ctx, 'pg', dt)
    project(s, ctx, 'es', dt)

    // Rebuild: a second subscription reads $all from position 0 into a new index, in bulk.
    const rebuild = p(ctx.params, 'rebuild', false)
    if (rebuild && !s.rbWas) {
      s.rb = { applied: 0, read: 0, acc: { t: 0 }, started: ctx.time, done: null }
      ctx.log('proj', `products_v2: new projection, subscribing to $all from position 0 (${commas(s.total)} events to replay)`, 'info')
      ctx.log('es', `[INFO ][o.e.c.m.MetadataCreateIndexService] [es-1] [products_v2] creating index, cause [api], shards [1]/[1]`, 'info')
    }
    if (!rebuild) s.rb = null
    s.rbWas = rebuild
    const rb = s.rb
    if (rb && rb.done === null && !ctx.failed.has('store') && !ctx.failed.has('proj')) {
      every(rb.acc, 1 / REBUILD_EVERY, dt, () => {
        const n = Math.min(REBUILD_BATCH, s.total - rb.read)
        if (n < 1) return
        ctx.emit({ hops: ['store', 'proj', 'es'], color: COLORS.sync, speed: PROJ, dropAt: ctx.failed.has('es') ? 2 : undefined, meta: { kind: 'rb', rb, from: rb.read, to: rb.read + n } })
        rb.read += n
      })
    }
    // Keep only the events a live projection may still need.
    const keep = Math.min(s.pg.applied, s.es.applied, s.pg.read, s.es.read) - 50
    if (keep - s.logBase > 400) {
      s.log = s.log.slice(keep - s.logBase)
      s.logBase = keep
    }
  },

  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta ?? {}
    const cmd = m.cmd as Cmd
    switch (m.kind) {
      case 'cmd':
        return start(s, ctx, cmd)
      case 'load': {
        if (dropped) {
          ctx.log('cmd', `ReserveStock ${SKUS[cmd.k]}: connect ECONNREFUSED 10.0.3.11:2113, answering 503`, 'err')
          s.m.errors.mark(ctx.time)
          reply(ctx, cmd, 503)
          return release(s, ctx, cmd.k)
        }
        // EventStoreDB reads the snapshot stream's last entry, then the events after it.
        const st = s.streams[cmd.k]
        const read = snapEvery(ctx) ? st.ver - st.snap : st.ver + 1
        m.ver = st.ver
        m.stock = st.stock
        m.read = read
        return
      }
      case 'append': {
        const st = s.streams[cmd.k]
        st.pend = Math.max(0, st.pend - 1)
        st.pendDelta += 1
        if (dropped) {
          ctx.log('cmd', `ReserveStock ${SKUS[cmd.k]}: append failed, EventStoreDB unavailable, answering 503`, 'err')
          s.m.errors.mark(ctx.time)
          reply(ctx, cmd, 503)
          return release(s, ctx, cmd.k)
        }
        const expected = m.expected as number
        if (expected !== -2 && st.ver !== expected) {
          m.conflict = true
          trip.backColor = COLORS.miss
          s.m.conflicts.mark(ctx.time)
          esdb(ctx, 'WRN', `WrongExpectedVersion on ${stream(cmd.k)}: expected ${expected}, current ${st.ver}`, 'warn')
          return
        }
        if (st.stock < 1) s.oversold++
        m.pos = append(s, ctx, cmd.k, 'StockReserved', -1)
        if (st.stock < 0) ctx.log('cmd', `${stream(cmd.k)} is at ${st.stock}: two handlers sold the same last unit (expectedRevision ANY)`, 'err')
        return
      }
      case 'restock': {
        const st = s.streams[m.k as number]
        st.pend = Math.max(0, st.pend - 1)
        st.pendDelta -= RESTOCK
        st.restocking = false
        if (dropped) return void s.restocks.push({ k: m.k as number, at: ctx.time + 1 })
        append(s, ctx, m.k as number, 'StockReceived', RESTOCK)
        esdb(ctx, 'INF', `Append to ${stream(m.k as number)}: StockReceived (qty ${RESTOCK}), event ${st.ver}`)
        return
      }
      case 'snap': {
        const st = s.streams[m.k as number]
        if (!dropped) st.snap = Math.max(st.snap, m.ver as number)
        return
      }
      case 'reply':
        if (m.status === 201) ctx.emit({ hops: ['shoppers', 'query', 'pg'], color: COLORS.request, back: true, backColor: COLORS.hit, speed: FAST, meta: { kind: 'reload', k: m.k, pos: m.pos } })
        return
      case 'reload': {
        // The page reads the product back: is the event it just wrote in stock_levels yet?
        const stale = s.pg.applied <= (m.pos as number)
        if (stale) trip.backColor = COLORS.miss
        s.reloads.push({ t: ctx.time, stale })
        s.m.queries.mark(ctx.time)
        return
      }
      case 'search':
        if (dropped) {
          s.m.failedQ.mark(ctx.time)
          ctx.log('query', `GET /search?q=kettle 502: elasticsearch:9200 connection refused`, 'err')
        } else s.m.queries.mark(ctx.time)
        return
      case 'proj': {
        const v = s[m.id as 'pg' | 'es']
        if (dropped) {
          v.read = v.applied
          v.pauseUntil = ctx.time + 1
          ctx.log('proj', `products_v1: bulk request failed, connect ECONNREFUSED 10.0.4.21:9200; retrying from checkpoint ${v.applied}`, 'err')
          return
        }
        if (m.from !== v.applied) return
        v.applied = m.to as number
        const n = (m.to as number) - (m.from as number)
        s.applied.add(ctx.time, n)
        const last = evAt(s, v.applied - 1)
        if (last) v.lat = [...v.lat.slice(-9), ctx.time - last.t]
        return
      }
      case 'rb': {
        const rb = m.rb as Rebuild
        if (rb !== s.rb) return
        if (dropped) return void (rb.read = rb.applied)
        if (m.from !== rb.applied) return
        rb.applied = m.to as number
        s.replayed.add(ctx.time, (m.to as number) - (m.from as number))
        if (s.total - rb.applied <= 20 && rb.done === null) {
          rb.done = ctx.time
          s.alias = 'products_v2'
          ctx.log('proj', `products_v2: caught up with $all at ${commas(rb.applied)} after ${num(ctx.time - rb.started)} s; switching to live`, 'ok')
          ctx.log('es', `[INFO ][o.e.c.m.MetadataIndexAliasesService] [es-1] alias [products] moved from [products_v1] to [products_v2]`, 'ok')
        }
        return
      }
    }
  },

  onReturn(s, trip, ctx) {
    const m = trip.meta ?? {}
    const cmd = m.cmd as Cmd
    if (m.kind === 'load') {
      const read = m.read as number
      const ms = 0.5 + 0.02 * read
      s.reads = [...s.reads.slice(-9), read]
      s.replayMs = [...s.replayMs.slice(-9), ms]
      if (read > 300 && ctx.time >= s.logLoadAt) {
        s.logLoadAt = ctx.time + 3
        ctx.log('cmd', `loaded ${stream(cmd.k)}: replayed ${commas(read)} events in ${num(ms)} ms (no snapshot)`, 'warn')
      }
      const n = snapEvery(ctx)
      if (n && read >= n) {
        s.m.snapshots.mark(ctx.time)
        ctx.log('cmd', `snapshot of ${stream(cmd.k)} at version ${m.ver} written to $snapshot-${stream(cmd.k)}`, 'info')
        ctx.emit({ hops: ['cmd', 'store'], color: COLORS.sync, speed: NEAR, dropAt: ctx.failed.has('store') ? 1 : undefined, meta: { kind: 'snap', k: cmd.k, ver: m.ver } })
      }
      return decide(s, ctx, cmd, m.ver as number, m.stock as number)
    }
    if (m.kind === 'append') {
      if (m.conflict) {
        cmd.tries++
        if (cmd.tries < MAX_TRIES) {
          ctx.log('cmd', `ReserveStock ${SKUS[cmd.k]} order=${cmd.order}: WrongExpectedVersion, reloading (try ${cmd.tries + 1} of ${MAX_TRIES})`, 'warn')
          return load(s, ctx, cmd)
        }
        s.m.errors.mark(ctx.time)
        reply(ctx, cmd, 503)
        return release(s, ctx, cmd.k)
      }
      reply(ctx, cmd, 201, m.pos as number)
      release(s, ctx, cmd.k)
    }
  },

  stats(s, ctx) {
    const rate = (k: keyof S['m']) => s.m[k].rate(ctx.time)
    const perSec = (node: string, label: string, n: number, bad = false): Stat => ({ node, label, value: num(n), num: n, tone: bad && n > 0 ? 'bad' : undefined })
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
    const lag = (id: 'pg' | 'es'): Stat[] => {
      const v = s[id]
      const oldest = s.total > v.applied ? evAt(s, v.applied) : undefined
      const l = Math.max(v.lat.length ? avg(v.lat) : 0, oldest ? ctx.time - oldest.t : 0)
      const behind = s.total - v.applied
      return [
        { node: id, label: 'Projection lag', value: l ? `${num(l)} s` : '–', num: l, tone: l > 3 ? 'bad' : undefined },
        { node: id, label: 'Behind by', value: String(behind), num: behind, tone: behind > 15 ? 'bad' : undefined },
      ]
    }
    s.reloads = s.reloads.filter((r) => ctx.time - r.t <= 6)
    const stale = s.reloads.length ? Math.round((100 * s.reloads.filter((r) => r.stale).length) / s.reloads.length) : 0
    const read = Math.round(avg(s.reads))
    const ms = avg(s.replayMs)
    const rb = s.rb
    const progress = rb ? (rb.done !== null ? 100 : Math.floor((100 * rb.applied) / s.total)) : 0
    return [
      perSec('shoppers', 'Checkouts / s', rate('sent')),
      perSec('shoppers', 'Errors / s', rate('errors'), true),
      { node: 'cmd', label: 'Events read per load', value: s.reads.length ? String(read) : '–', num: read, tone: read > 300 ? 'bad' : undefined },
      { node: 'cmd', label: 'Replay time', value: s.replayMs.length ? `${num(ms)} ms` : '–', num: Math.round(ms * 10) / 10, tone: ms > 6 ? 'bad' : undefined },
      perSec('cmd', 'Version conflicts / s', rate('conflicts')),
      { node: 'cmd', label: 'Oversold', value: String(s.oversold), num: s.oversold, tone: s.oversold > 0 ? 'bad' : 'good' },
      perSec('store', 'Events appended / s', rate('appended')),
      { node: 'store', label: 'Events in store', value: commas(s.total), num: s.total },
      perSec('store', 'Snapshots / s', rate('snapshots')),
      perSec('proj', 'Events applied / s', s.applied.rate(ctx.time)),
      perSec('proj', 'Replayed / s', s.replayed.rate(ctx.time)),
      ...lag('pg'),
      ...lag('es'),
      { node: 'es', label: 'Rebuild progress', value: rb ? `${progress}%` : '–', num: progress },
      perSec('query', 'Queries / s', rate('queries')),
      { node: 'query', label: 'Stale reads', value: s.reloads.length ? `${stale}%` : '–', num: stale, tone: stale > 0 ? 'bad' : 'good' },
      perSec('query', 'Failed queries / s', rate('failedQ'), true),
    ]
  },

  loads(s) {
    return { pg: Math.min(1, (s.total - s.pg.applied) / 60), es: Math.min(1, (s.total - s.es.applied) / 60) }
  },

  config(s, ctx): ConfigFile[] {
    const mode = s.mode
    const n = snapEvery(ctx)
    const speed = p(ctx.params, 'speed', 20)
    return [
      {
        node: 'cmd',
        path: '/srv/stock-service/config/production.json',
        text: JSON.stringify({
          eventstore: 'esdb://eventstore.internal:2113?tls=false',
          streamPrefix: 'stock-',
          snapshots: n ? { every: n, stream: '$snapshot-{streamId}' } : { every: null },
          concurrency: mode === 'single'
            ? { routing: 'one owner per sku (consistent hash)', stateInMemory: true, expectedRevision: 'owner revision' }
            : { routing: 'any handler', expectedRevision: mode === 'check' ? 'revision read at load' : 'ANY', retries: mode === 'check' ? MAX_TRIES - 1 : 0 },
          restock: { whenAvailable: 0, quantity: RESTOCK },
        }, null, 2),
      },
      {
        node: 'store',
        path: '/etc/eventstore/eventstore.conf',
        text: ['---', 'Db: /var/lib/eventstore', 'Index: /var/lib/eventstore/index', 'Log: /var/log/eventstore', 'NodeIp: 10.0.3.11', 'HttpPort: 2113', 'Insecure: true', 'EnableAtomPubOverHttp: true', 'RunProjections: None', `# $all head position: ${s.total}`].join('\n'),
      },
      {
        node: 'proj',
        path: '/srv/projector/projections.yaml',
        text: [
          'subscription:',
          '  stream: $all',
          '  filter: { eventTypePrefix: Stock }',
          '  kind: catch-up',
          'projections:',
          '  - name: stock_levels',
          '    target: postgresql://projector@readmodels:5432/shop',
          `    checkpoint: ${s.pg.applied}`,
          `    maxEventsPerSecond: ${speed}`,
          `  - name: ${s.rb?.done !== null && s.rb ? 'products_v2' : 'products_v1'}`,
          `    target: http://elasticsearch:9200/${s.rb?.done !== null && s.rb ? 'products_v2' : 'products_v1'}`,
          `    checkpoint: ${s.es.applied}`,
          `    maxEventsPerSecond: ${speed}`,
          ...(s.rb && s.rb.done === null
            ? ['  - name: products_v2           # rebuilding', '    target: http://elasticsearch:9200/products_v2', `    checkpoint: ${s.rb.applied}`, '    bulkSize: 500', '    startFrom: 0']
            : []),
        ].join('\n'),
      },
    ]
  },

  onCommand(s, id, ctx) {
    if (id === 'stream') {
      const k = 0
      const st = s.streams[k]
      const recent = s.log.filter((e) => e.k === k).slice(-3).reverse()
      ctx.print('{')
      ctx.print(`  "title": "Event stream '${stream(k)}'",`)
      ctx.print(`  "streamId": "${stream(k)}",`)
      ctx.print('  "headOfStream": true,')
      ctx.print('  "entries": [')
      const rows = recent.length ? recent.map((e, i) => ({ n: st.ver - i, type: e.type })) : [{ n: st.ver, type: 'StockReserved' }, { n: st.ver - 1, type: 'StockReserved' }]
      rows.forEach((r, i) => ctx.print(`    { "eventNumber": ${r.n}, "eventType": "${r.type}", "data": { "sku": "${SKUS[k]}", "qty": ${r.type === 'StockReceived' ? RESTOCK : 1} } }${i < rows.length - 1 ? ',' : ''}`))
      ctx.print('  ]')
      ctx.print('}')
      ctx.print(`# ${st.ver + 1} events in the stream; available now: ${st.stock}`, 'info')
      const n = snapEvery(ctx)
      ctx.print(n ? `# latest snapshot at version ${st.snap}: a load replays ${st.ver - st.snap} events` : `# snapshots are off: a load replays all ${st.ver + 1} events`, n ? 'ok' : 'warn')
    } else if (id === 'checkpoints') {
      const rows: [string, number][] = [['stock_levels', s.pg.applied], [s.alias === 'products_v2' ? 'products_v2' : 'products_v1', s.es.applied]]
      if (s.rb && s.rb.done === null) rows.push(['products_v2', s.rb.applied])
      ctx.print('     name     | position')
      ctx.print('--------------+----------')
      for (const [name, pos] of rows) ctx.print(` ${name.padEnd(12)} | ${String(pos).padStart(8)}`)
      ctx.print(`(${rows.length} rows)`)
      ctx.print('')
      ctx.print(`# EventStoreDB $all is at position ${s.total}`, 'info')
      for (const [name, pos] of rows) ctx.print(`# ${name}: ${s.total - pos} events behind`, s.total - pos > 15 ? 'warn' : 'ok')
    } else if (id === 'aliases') {
      ctx.print('alias    index       filter routing.index routing.search is_write_index')
      ctx.print(`products ${s.alias} -      -             -              -`)
      if (s.rb && s.rb.done === null) ctx.print(`# products_v2 is being rebuilt from $all: ${Math.floor((100 * s.rb.applied) / s.total)}% done; the alias moves when it catches up`, 'info')
      else if (s.alias === 'products_v2') ctx.print('# products_v2 was rebuilt from position 0 and now serves every search', 'ok')
      else ctx.print('# searches use the alias, so a rebuilt index can take over without a deploy', 'info')
    }
  },
}
