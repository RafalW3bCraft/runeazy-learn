import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p, pct } from '../types'

/**
 * Cache stampede and hot keys: the shop's product pages, cached in a three-node Redis cluster in front of
 * PostgreSQL, read by three app servers. Product 42, the best seller, is a quarter of all page views (four fifths in
 * a flash sale, when traffic also doubles), and its page is built by a heavy query (WORK_HOT seconds of database
 * time; any other product WORK seconds). Every page is cached for TTL seconds.
 *
 * The database runs CAP queries at full speed; with more in flight they share it (processor sharing), so each takes
 * longer. A query still running after TIMEOUT seconds is cancelled (statement_timeout) and its pages fail. So when
 * product 42 expires and every request in the next second or so misses, each sends its own query: the stampede. The
 * pile slows every query, which keeps the key missing for longer, which piles up more.
 *
 * "Rebuild on expiry" picks what a miss does:
 *   none     every miss queries the database (plain cache-aside).
 *   single   single-flight in each app server: one query per key per server, the other requests wait for it.
 *   lock     a lock in Redis (SET lock:<key> NX PX 5000): one query per key in the whole shop, the rest wait.
 *   stale    entries are kept GRACE seconds past their TTL; an expired one is served as it is while one request,
 *            holding the lock, refreshes it in the background. Nobody waits unless the key is missing outright.
 *   early    XFetch (Vattani et al. 2015): each read refreshes the entry early with a probability that rises
 *            towards its expiry: when now - delta * beta * ln(rand) >= expiry, delta being the last rebuild time
 *            (beta BETA). While one refresh runs, the others read the copy, which is still fresh. A key that has
 *            already expired is a plain miss: XFetch does not help a cold key.
 *
 * TTL jitter adds a random +-20% to each TTL, so keys filled together do not expire together. Hot key handling
 * spreads product 42 over three copies (product:42#1..#3, one on each node) or keeps it for LOCAL_TTL seconds in
 * each app server's memory. A Redis node does REDIS_CAP reads a second at 100% CPU; past that, reads time out.
 * Changing the cache key version empties the cache at once, like a deploy that changes the key prefix; with
 * "Warm up first" the app fills the new version in the background, WARMERS queries at a time, most popular first,
 * and switches to it only when it is full.
 */
const NODES = ['r1', 'r2', 'r3']
const APPS = ['app1', 'app2', 'app3']
const KEYS = 40
const [TTL, GRACE, LOCAL_TTL, JITTER] = [15, 60, 2, 0.2]
const [WORK_HOT, WORK, CAP, TIMEOUT] = [1.2, 0.3, 2, 5]
const [HOT_SHARE, SALE_SHARE, SALE_TRAFFIC] = [0.25, 0.8, 2]
const [REDIS_CAP, WARMERS, BETA, POOL] = [12, 3, 2, 2]
/** A page that waited longer than this for the database counts as slow, in seconds. */
const SLOW = 0.5
/** Rolling windows for the per-minute numbers and the peak, in seconds. */
const WINDOW = 30

type Protect = 'none' | 'single' | 'lock' | 'stale' | 'early'
type Hot = 'one' | 'copies' | 'local'

interface Entry {
  /** When it stops being fresh (its TTL). */
  exp: number
  /** When Redis deletes it: the TTL, plus the grace period when stale entries are kept. */
  hard: number
  /** How long its last rebuild took, for XFetch. */
  delta: number
}
interface Query {
  id: number
  key: string
  k: number
  node: number
  app: number
  start: number
  work: number
  done: number
  /** Requests waiting for it: when each started. */
  waiters: number[]
  lock: boolean
  kind: 'miss' | 'refresh' | 'early' | 'warm'
  /** Single-flight and down-node queries fill nothing in Redis when the node is down. */
  fill: boolean
  version: string
  /** It has a connection and runs in the database (else it waits for one in the app's pool). */
  running: boolean
}

interface S {
  acc: { t: number }
  cache: Map<string, Entry>[]
  local: number[]
  queries: Query[]
  qid: number
  recent: boolean[]
  m: Record<'queries' | 'stale' | 'r0' | 'r1' | 'r2', RateMeter>
  /** Timestamps for the per-minute numbers (WINDOW seconds) and the in-flight peak. */
  dups: number[]
  slow: number[]
  errors: number[]
  inflight: { t: number; n: number }[]
  times: { t: number; ms: number }[]
  lastMs: number
  version: string
  warming: string | null
  warmNext: number
  logBudget: number
  lastLog: number
}

const down = (ctx: SimContext, n: number) => ctx.failed.has(NODES[n])
const protect = (ctx: SimContext) => p(ctx.params, 'protect', 'none') as Protect
const hotMode = (ctx: SimContext) => p(ctx.params, 'hot', 'one') as Hot
const keyName = (version: string, k: number, copy?: number) => `${version}:product:${k === 0 ? 42 : 100 + k}${copy !== undefined ? `#${copy + 1}` : ''}`
const nodeOf = (k: number, copy?: number) => (copy !== undefined ? (1 + copy) % 3 : k === 0 ? 1 : k % 3)
const prune = (xs: number[], now: number) => {
  while (xs.length && now - xs[0] > WINDOW) xs.shift()
}
const perMin = (xs: number[]) => (xs.length * 60) / WINDOW

/** Popularity of the other products: a Zipf-like curve over products 1..KEYS-1. */
const WEIGHTS = Array.from({ length: KEYS - 1 }, (_, i) => 1 / (i + 1))
const WEIGHT_SUM = WEIGHTS.reduce((a, b) => a + b, 0)
function pick(rand: () => number, sale: boolean) {
  if (rand() < (sale ? SALE_SHARE : HOT_SHARE)) return 0
  let r = rand() * WEIGHT_SUM
  for (let i = 0; i < WEIGHTS.length; i++) {
    r -= WEIGHTS[i]
    if (r <= 0) return i + 1
  }
  return KEYS - 1
}

function ttl(ctx: SimContext) {
  return p(ctx.params, 'jitter', false) ? TTL * (1 - JITTER + 2 * JITTER * ctx.rand()) : TTL
}

function log(s: S, ctx: SimContext, node: string, text: string, tone: 'info' | 'ok' | 'warn' | 'err' = 'info') {
  if (Math.floor(ctx.time) !== s.lastLog) {
    s.lastLog = Math.floor(ctx.time)
    s.logBudget = 6
  }
  if (s.logBudget-- > 0) ctx.log(node, text, tone)
}

const pgTime = (ctx: SimContext) => `2026-11-18 ${clock(ctx.time)}.${String(Math.floor((ctx.time % 1) * 1000)).padStart(3, '0')} UTC`

function startQuery(s: S, ctx: SimContext, q: Omit<Query, 'id' | 'start' | 'done' | 'work' | 'running'>) {
  const query: Query = { ...q, id: ++s.qid, start: ctx.time, done: 0, work: q.k === 0 ? WORK_HOT : WORK, running: false }
  if (s.queries.some((o) => o.key === q.key && o.version === q.version) && q.kind !== 'warm') s.dups.push(ctx.time)
  s.queries.push(query)
  s.m.queries.mark(ctx.time)
  ctx.emit({ hops: [APPS[q.app], 'db'], color: COLORS.miss, meta: { kind: 'query' } })
  return query
}

function finish(s: S, ctx: SimContext, q: Query, ok: boolean) {
  const took = ctx.time - q.start
  if (ok) {
    s.times.push({ t: ctx.time, ms: took * 1000 })
    s.lastMs = took * 1000
    if (q.fill && !down(ctx, q.node)) {
      const exp = ctx.time + ttl(ctx)
      // Stored with a longer Redis TTL than its freshness, so that an expired page can still be served stale.
      s.cache[q.node].set(q.key, { exp, hard: exp + GRACE, delta: took })
      ctx.emit({ hops: ['db', APPS[q.app], NODES[q.node]], color: COLORS.sync, reply: true })
    } else ctx.emit({ hops: ['db', APPS[q.app]], color: COLORS.hit, reply: true })
    for (const w of q.waiters) if (ctx.time - w > SLOW) s.slow.push(ctx.time)
    if (took > 1) log(s, ctx, 'db', `${pgTime(ctx)} [${48000 + (q.id % 900)}] LOG:  duration: ${(took * 1000).toFixed(3)} ms  statement: SELECT p.*, s.stock, r.avg_rating FROM products p JOIN stock s USING (id) JOIN review_stats r USING (id) WHERE p.id = ${q.k === 0 ? 42 : 100 + q.k}`, took > 3 ? 'warn' : 'info')
  } else {
    for (let i = 0; i < q.waiters.length; i++) s.errors.push(ctx.time)
    ctx.emit({ hops: [APPS[q.app], 'db'], color: COLORS.error, dropAt: 1 })
    log(s, ctx, 'db', `${pgTime(ctx)} [${48000 + (q.id % 900)}] ERROR:  canceling statement due to statement timeout`, 'err')
    if (q.waiters.length) log(s, ctx, APPS[q.app], `[${clock(ctx.time)}] GET /products/${q.k === 0 ? 42 : 100 + q.k} 504 ${Math.round(took * 1000)} ms: database timeout (${q.waiters.length} waiting)`, 'err')
  }
}

export const cacheStampede: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    cache: NODES.map(() => new Map()),
    local: APPS.map(() => -1),
    queries: [],
    qid: 0,
    recent: [],
    m: { queries: new RateMeter(), stale: new RateMeter(), r0: new RateMeter(), r1: new RateMeter(), r2: new RateMeter() },
    dups: [],
    slow: [],
    errors: [],
    inflight: [],
    times: [],
    lastMs: 0,
    version: '',
    warming: null,
    warmNext: 0,
    logBudget: 6,
    lastLog: -1,
  }),

  tick(s, ctx, dt) {
    const now = ctx.time
    const mode = protect(ctx)
    const hot = hotMode(ctx)
    const sale = p(ctx.params, 'sale', false)
    const wanted = p(ctx.params, 'version', 'v1')

    // The first moment: a cache that has run for hours. Every page is in it, filled at different times; product 42
    // was last filled 9 s ago, so it expires in 6 s.
    if (!s.version) {
      s.version = wanted
      for (let k = 0; k < KEYS; k++) {
        const copies = k === 0 ? [undefined, 0, 1, 2] : [undefined]
        for (const c of copies) {
          const exp = k === 0 ? 6 + (c ?? 0) * 4 : TTL * (0.15 + 0.85 * ctx.rand())
          s.cache[nodeOf(k, c)].set(keyName(wanted, k, c), { exp, hard: exp + GRACE, delta: k === 0 ? WORK_HOT : WORK })
        }
      }
    }

    // A changed key version: switch at once (cold), or warm the new one up first.
    if (wanted !== s.version && wanted !== s.warming) {
      if (p(ctx.params, 'warm', false)) {
        s.warming = wanted
        s.warmNext = 0
        log(s, ctx, 'app1', `[${clock(now)}] cache: warming ${wanted}: loading ${KEYS} product pages, ${WARMERS} at a time; reads stay on ${s.version}`, 'info')
      } else {
        s.warming = null
        s.version = wanted
        log(s, ctx, 'app1', `[${clock(now)}] cache: key prefix is now ${wanted}: every page misses until it is rebuilt`, 'warn')
      }
    }
    if (s.warming && s.warming !== wanted && wanted === s.version) s.warming = null
    if (s.warming) {
      const v = s.warming
      const loading = s.queries.filter((q) => q.kind === 'warm').length
      for (let i = loading; i < WARMERS && s.warmNext < KEYS; i++) {
        const k = s.warmNext++
        const copies = k === 0 && hot === 'copies' ? [0, 1, 2] : [undefined]
        for (const c of copies) startQuery(s, ctx, { key: keyName(v, k, c), k, node: nodeOf(k, c), app: k % 3, waiters: [], lock: true, kind: 'warm', fill: true, version: v })
      }
      if (s.warmNext >= KEYS && !s.queries.some((q) => q.kind === 'warm')) {
        s.version = v
        s.warming = null
        log(s, ctx, 'app1', `[${clock(now)}] cache: ${v} is warm (${KEYS} pages): reads switch to it`, 'ok')
      }
    }

    // Each app server has POOL connections to the database: a query waits for a free one. The database runs CAP
    // queries at full speed, more share it. A page that has waited TIMEOUT seconds gives up, and its query with it.
    const dbDown = ctx.failed.has('db')
    for (let a = 0; a < APPS.length; a++) {
      let busy = s.queries.filter((q) => q.app === a && q.running).length
      for (const q of s.queries) if (busy < POOL && q.app === a && !q.running) (q.running = true), busy++
    }
    const running = s.queries.filter((q) => q.running).length
    const speed = running ? Math.min(1, CAP / running) : 1
    for (const q of [...s.queries]) {
      if (q.running) q.done += dt * speed
      const ok = !dbDown && q.done >= q.work
      const fail = dbDown || now - q.start >= TIMEOUT
      if (ok || fail) {
        s.queries.splice(s.queries.indexOf(q), 1)
        finish(s, ctx, q, ok)
      }
    }
    // Redis drops what has expired (and, with no grace, what is stale).
    for (const [n, c] of s.cache.entries()) {
      if (down(ctx, n)) c.clear()
      for (const [key, e] of c) if (e.hard <= now) c.delete(key)
    }

    const rate = p(ctx.params, 'rps', 12) * (sale ? SALE_TRAFFIC : 1) * ctx.traffic
    every(s.acc, rate, dt, () => {
      const k = pick(() => ctx.rand(), sale)
      const a = Math.floor(ctx.rand() * 3)
      const app = APPS[a]
      const hit = (fresh: boolean) => {
        s.recent.push(fresh)
        if (s.recent.length > 200) s.recent.shift()
      }

      // Product 42 kept in the app server's own memory for a moment.
      if (k === 0 && hot === 'local' && s.local[a] > now) {
        hit(true)
        ctx.emit({ hops: ['users', app], color: COLORS.request, back: true, backColor: COLORS.hit })
        return
      }
      const copy = k === 0 && hot === 'copies' ? Math.floor(ctx.rand() * 3) : undefined
      const n = nodeOf(k, copy)
      const node = NODES[n]
      const key = keyName(s.version, k, copy)
      const path = ['users', app, node]

      if (down(ctx, n)) {
        // No cache: straight to the database, every time.
        hit(false)
        ctx.emit({ hops: ['users', app], color: COLORS.request, back: true, backColor: COLORS.miss })
        const mine = mode === 'single' ? s.queries.find((q) => q.key === key && q.app === a && q.kind !== 'warm') : undefined
        if (mine) mine.waiters.push(now)
        else startQuery(s, ctx, { key, k, node: n, app: a, waiters: [now], lock: false, kind: 'miss', fill: false, version: s.version })
        return
      }

      // A Redis node past 100% CPU: reads queue, and some time out.
      const meter = s.m[`r${n}` as 'r0']
      meter.mark(now)
      const load = meter.rate(now, 2) / REDIS_CAP
      if (load > 1 && ctx.rand() > 1 / load) {
        s.errors.push(now)
        ctx.emit({ hops: path, color: COLORS.request, dropAt: 2, dropTag: 'timeout' })
        log(s, ctx, app, `[${clock(now)}] ioredis: Command timed out: GET ${key} (${node.replace('r', 'redis-')}:6379, ${pct(load)} CPU)`, 'err')
        return
      }

      const e = s.cache[n].get(key)
      const inflight = s.queries.find((q) => q.key === key && q.version === s.version && q.kind !== 'warm') ?? s.queries.find((q) => q.key === key && q.version === s.version)
      if (e && now < e.exp) {
        // XFetch: refresh early, with a chance that rises as expiry nears.
        // A request that wins the roll while a refresh of this key is already running just reads the fresh copy.
        if (mode === 'early' && !inflight && now - e.delta * BETA * Math.log(Math.max(1e-9, ctx.rand())) >= e.exp) {
          hit(false)
          log(s, ctx, app, `[${clock(now)}] xfetch: refreshing ${key} ${num(e.exp - now)} s before it expires`, 'info')
          startQuery(s, ctx, { key, k, node: n, app: a, waiters: [now], lock: false, kind: 'early', fill: true, version: s.version })
          ctx.emit({ hops: path, color: COLORS.request, back: true, backColor: COLORS.miss })
          return
        }
        hit(true)
        if (k === 0 && hot === 'local') s.local[a] = now + LOCAL_TTL
        ctx.emit({ hops: path, color: COLORS.request, back: true, backColor: COLORS.hit })
        return
      }

      if (e && mode === 'stale') {
        // Expired but kept: serve it as it is, and let one request refresh it behind the scenes.
        hit(true)
        s.m.stale.mark(now)
        if (k === 0 && hot === 'local') s.local[a] = now + LOCAL_TTL
        ctx.emit({ hops: path, color: COLORS.request, back: true, backColor: COLORS.hit })
        if (!inflight) {
          log(s, ctx, app, `[${clock(now)}] cache: ${key} is ${num(now - e.exp)} s stale: served, refreshing in the background (SET lock:${key} NX PX 5000 -> OK)`, 'info')
          startQuery(s, ctx, { key, k, node: n, app: a, waiters: [], lock: true, kind: 'refresh', fill: true, version: s.version })
        }
        return
      }

      // A miss.
      hit(false)
      ctx.emit({ hops: path, color: COLORS.request, back: true, backColor: COLORS.miss })
      if (mode === 'single') {
        const mine = s.queries.find((q) => q.key === key && q.app === a && q.version === s.version)
        if (mine) {
          mine.waiters.push(now)
          return
        }
        startQuery(s, ctx, { key, k, node: n, app: a, waiters: [now], lock: false, kind: 'miss', fill: true, version: s.version })
        return
      }
      if (mode === 'lock' || mode === 'stale') {
        const held = s.queries.find((q) => q.key === key && q.lock && q.version === s.version)
        if (held) {
          held.waiters.push(now)
          return
        }
        if (k === 0) log(s, ctx, app, `[${clock(now)}] cache: miss on ${key}: SET lock:${key} NX PX 5000 -> OK, rebuilding; others wait`, 'info')
        startQuery(s, ctx, { key, k, node: n, app: a, waiters: [now], lock: true, kind: 'miss', fill: true, version: s.version })
        return
      }
      startQuery(s, ctx, { key, k, node: n, app: a, waiters: [now], lock: false, kind: 'miss', fill: true, version: s.version })
    })

    // Rolling windows.
    for (const xs of [s.dups, s.slow, s.errors]) prune(xs, now)
    s.inflight.push({ t: now, n: s.queries.length })
    while (s.inflight.length && now - s.inflight[0].t > WINDOW) s.inflight.shift()
    while (s.times.length && now - s.times[0].t > 3) s.times.shift()
  },

  stats(s, ctx) {
    const now = ctx.time
    const hits = s.recent.filter(Boolean).length
    const rate = s.recent.length ? hits / s.recent.length : 0
    const peak = s.inflight.reduce((m, x) => Math.max(m, x.n), 0)
    const qps = s.m.queries.rate(now)
    const ms = s.times.length ? s.times.reduce((a, b) => a + b.ms, 0) / s.times.length : s.lastMs
    const errs = perMin(s.errors)
    const slow = perMin(s.slow)
    const dups = perMin(s.dups)
    const per = (label: string, n: number, bad: boolean, node?: string): Stat => ({ node, label, value: num(n, 0), num: n, tone: bad ? 'bad' : 'good' })
    return [
      { node: 'app1', label: 'Cache hit rate', value: s.recent.length ? pct(rate) : '–', num: s.recent.length ? rate * 100 : undefined, tone: rate > 0.9 ? 'good' : rate < 0.7 ? 'bad' : 'neutral' },
      per('Slow pages / min', slow, slow > 0, 'users'),
      per('Errors / min', errs, errs > 0, 'users'),
      { node: 'db', label: 'Database queries / s', value: num(qps), num: qps, tone: qps > 8 ? 'bad' : 'neutral' },
      { node: 'db', label: 'Queries in flight', value: String(s.queries.length), num: s.queries.length, tone: s.queries.length > CAP ? 'bad' : 'neutral' },
      { node: 'db', label: 'Peak in flight', value: String(peak), num: peak, tone: peak > 2 * CAP ? 'bad' : 'neutral' },
      { node: 'db', label: 'Query time', value: `${Math.round(ms)} ms`, num: Math.round(ms), tone: ms > 1500 ? 'bad' : 'neutral' },
      per('Duplicate queries / min', dups, dups > 0, 'db'),
      { node: 'app1', label: 'Served stale / s', value: num(s.m.stale.rate(now)), num: s.m.stale.rate(now) },
      ...NODES.flatMap((id, n): Stat[] => {
        const cpu = down(ctx, n) ? 0 : (s.m[`r${n}` as 'r0'].rate(now, 2) / REDIS_CAP) * 100
        return [
          { node: id, label: 'CPU', value: down(ctx, n) ? 'down' : `${Math.round(cpu)}%`, num: Math.round(cpu), tone: cpu > 100 ? 'bad' : cpu > 75 ? 'neutral' : 'good' },
          { node: id, label: 'Keys', value: String([...s.cache[n].keys()].filter((key) => key.startsWith(`${s.version}:`)).length), num: [...s.cache[n].keys()].filter((key) => key.startsWith(`${s.version}:`)).length },
        ]
      }),
      { node: 'app1', label: 'Key version', value: s.warming ? `${s.version} (warming ${s.warming})` : s.version },
    ]
  },

  loads(s) {
    return { db: Math.min(1, s.queries.length / (3 * CAP)) }
  },

  config(_s, ctx): ConfigFile[] {
    const mode = protect(ctx)
    const hot = hotMode(ctx)
    const jitter = p(ctx.params, 'jitter', false)
    const code: Record<Protect, string[]> = {
      none: [
        '  let page = await redis.get(key)',
        '  if (page) return page',
        '  page = await buildPage(id)          // every miss queries',
        `  await redis.set(key, page, 'EX', ttl())`,
        '  return page',
      ],
      single: [
        '  let page = await redis.get(key)',
        '  if (page) return page',
        '  // one query per key in this process; the rest await it',
        '  if (!inFlight.has(key)) inFlight.set(key, buildPage(id)',
        '    .finally(() => inFlight.delete(key)))',
        '  page = await inFlight.get(key)',
        `  await redis.set(key, page, 'EX', ttl())`,
        '  return page',
      ],
      lock: [
        '  let page = await redis.get(key)',
        '  if (page) return page',
        `  const got = await redis.set('lock:' + key, me, 'NX', 'PX', 5000)`,
        '  if (!got) return waitFor(key)       // poll every 50 ms',
        '  page = await buildPage(id)',
        `  await redis.set(key, page, 'EX', ttl())`,
        `  await redis.del('lock:' + key)`,
        '  return page',
      ],
      stale: [
        '  const hit = await redis.get(key)    // { page, freshUntil }',
        '  if (hit && Date.now() < hit.freshUntil) return hit.page',
        '  if (hit) {                          // stale: serve it now',
        `    refreshInBackground(key, id)      // under lock:${'{key}'}`,
        '    return hit.page',
        '  }',
        '  return rebuildUnderLock(key, id)    // missing: one rebuilds',
      ],
      early: [
        '  const hit = await redis.get(key)    // { page, delta, expiry }',
        '  const beta = 2                     // above 1: refresh earlier',
        '  if (hit && Date.now() - hit.delta * beta * Math.log(Math.random())',
        '      < hit.expiry) return hit.page   // XFetch: not yet',
        '  const t0 = Date.now()',
        '  const page = await buildPage(id)',
        `  await redis.set(key, { page, delta: Date.now() - t0, ... })`,
        '  return page',
      ],
    }
    return [
      {
        node: 'app1',
        path: '/srv/shop/lib/productCache.js',
        text: [
          `// Rebuild on expiry: ${mode}. Hot key: ${hot}.`,
          `const TTL = ${TTL}`,
          `const ttl = () => ${jitter ? `Math.round(TTL * (0.8 + 0.4 * Math.random()))  // jitter +-20%` : 'TTL'}`,
          ...(hot === 'local' ? ['const local = new LRU({ max: 100, ttl: 2000 })  // 2 s in this process'] : []),
          '',
          'export async function productPage(id) {',
          `  const key = \`${p(ctx.params, 'version', 'v1')}:product:\${id}${hot === 'copies' ? "${id === 42 ? '#' + (1 + rand(3)) : ''}" : ''}\``,
          ...(hot === 'local' ? ['  if (id === 42 && local.has(key)) return local.get(key)'] : []),
          ...code[mode],
          '}',
        ].join('\n'),
      },
      {
        node: 'r2',
        path: '/etc/redis/redis.conf',
        text: [
          'port 6379',
          'cluster-enabled yes            # 3 primaries: redis-1, redis-2, redis-3',
          'maxmemory 4gb',
          'maxmemory-policy allkeys-lfu   # lets redis-cli --hotkeys count reads',
          'io-threads 4',
          'save ""                        # a cache: no snapshot, empty after a restart',
        ].join('\n'),
      },
      {
        node: 'db',
        path: '/etc/postgresql/16/main/postgresql.conf',
        text: [
          'max_connections = 200',
          `max_parallel_workers = ${CAP}          # ${CAP} cores: ${CAP} queries at full speed`,
          `statement_timeout = '${TIMEOUT}s'          # a page waits at most ${TIMEOUT} s`,
          "log_min_duration_statement = '1s'  # log every query slower than 1 s",
        ].join('\n'),
      },
    ]
  },

  onCommand(s, id, ctx) {
    const now = ctx.time
    const hot = hotMode(ctx)
    if (id === 'ttl') {
      const key = keyName(s.version, 0, hot === 'copies' ? 0 : undefined)
      const e = s.cache[nodeOf(0, hot === 'copies' ? 0 : undefined)].get(key)
      if (!e) {
        ctx.print('(integer) -2', 'warn')
        ctx.print(`${key} is not in the cache: the next read misses.`, 'warn')
      } else if (now >= e.exp) {
        ctx.print(`(integer) ${Math.max(1, Math.round(e.hard - now))}`, 'info')
        ctx.print(`Its TTL ran out ${num(now - e.exp)} s ago: stale, but Redis keeps it a while longer, so it can be served while it is rebuilt.`, 'info')
      } else {
        ctx.print(`(integer) ${Math.max(1, Math.round(e.hard - now))}`, 'ok')
        ctx.print(`Redis keeps it ${GRACE} s past its TTL; it is fresh for ${num(e.exp - now)} s more. Then the next reads of it miss.`, 'info')
      }
      return
    }
    if (id === 'hotkeys') {
      const n = 1
      ctx.print('# Scanning the entire keyspace to find hot keys as well as', 'info')
      ctx.print('# average sizes per key type.  You can use -i 0.1 to sleep 0.1 sec', 'info')
      ctx.print('# per 100 SCAN commands (not usually needed).', 'info')
      ctx.print('')
      const sale = p(ctx.params, 'sale', false)
      const top = hot === 'copies' ? [[`${s.version}:product:42#1`, sale ? 120 : 60]] : [[`${s.version}:product:42`, hot === 'local' ? 40 : sale ? 255 : 160]]
      const rows = [...top, [`${s.version}:product:101`, 44], [`${s.version}:product:104`, 31]] as [string, number][]
      for (const [key, c] of rows) ctx.print(`[00.00%] Hot key '"${key}"' found so far with counter ${c}`, 'info')
      ctx.print('')
      ctx.print('-------- summary -------', 'info')
      ctx.print('')
      ctx.print(`Sampled ${s.cache[n].size} keys in the keyspace!`, 'info')
      for (const [key, c] of rows) ctx.print(`hot key found with counter: ${c}\tkeyname: "${key}"`, c > 100 ? 'warn' : 'info')
      return
    }
    if (id === 'stats') {
      const cpu = Math.round((s.m.r1.rate(now, 2) / REDIS_CAP) * 100)
      const hits = s.recent.filter(Boolean).length
      ctx.print('# Stats', 'info')
      ctx.print(`instantaneous_ops_per_sec:${Math.round(s.m.r1.rate(now, 2) * 1000)}`, 'info')
      ctx.print(`keyspace_hits:${hits * 137}`, 'info')
      ctx.print(`keyspace_misses:${(s.recent.length - hits) * 137}`, 'info')
      ctx.print(`expired_keys:${s.qid * 3}`, 'info')
      ctx.print(`# CPU on redis-2: about ${cpu}% of one core${cpu > 100 ? ': past what it can do, reads are timing out' : ''}`, cpu > 100 ? 'err' : 'ok')
      return
    }
    if (id === 'activity') {
      const groups = new Map<number, number>()
      for (const q of s.queries) groups.set(q.k, (groups.get(q.k) ?? 0) + 1)
      ctx.print(' count |                    query', 'info')
      ctx.print('-------+------------------------------------------------', 'info')
      if (!groups.size) ctx.print('(0 rows): nothing running right now', 'ok')
      for (const [k, c] of [...groups].sort((a, b) => b[1] - a[1]).slice(0, 6)) ctx.print(`${String(c).padStart(6)} | SELECT p.*, s.stock, ... WHERE p.id = ${k === 0 ? 42 : 100 + k}`, c > 1 ? 'warn' : 'info')
      if ([...groups.values()].some((c) => c > 1)) ctx.print('The same query, running several times at once: a stampede.', 'warn')
    }
  },
}
