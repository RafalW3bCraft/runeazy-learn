import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p, pct } from '../types'

/**
 * Local and shared caches: three app servers, each with a small in-process LRU cache (lru-cache in Node), in front
 * of one shared Redis, in front of PostgreSQL. A read tries the server's own memory, then Redis, then the database,
 * and fills the layers it missed on the way back. A price change updates the database and deletes the key from
 * Redis; the other servers' local copies stay stale until their TTL runs out, unless the writer publishes the key
 * on a Redis pub/sub channel that every server listens to.
 *
 * Times are those of a real request's data fetch: about 100 ns for a local hit, about 1 ms for a Redis round trip
 * and about 5 ms for a database query, so a full miss costs 1 + 5 ms.
 */

const APPS = ['app1', 'app2', 'app3'] as const
type App = (typeof APPS)[number]
/** How many entries each server's local cache holds (lru-cache `max`). */
export const LOCAL_MAX = 20
const LOCAL_MS = 0.0001
const REDIS_MS = 1
const DB_MS = 5
const CATALOGUE = 60
const USERS = 300
/** The products on the front page, whose prices the staff keep changing. */
const ON_SALE = 10

interface Entry {
  /** The version of the row this copy was made from. */
  v: number
  /** Simulation time it expires at. */
  exp: number
}

interface S {
  acc: { t: number }
  wacc: { t: number }
  rr: number
  mode: string
  locals: Record<App, Map<number, Entry>>
  /** Redis: key to the version it holds. */
  redis: Map<number, number>
  /** The database: key to its current version. */
  db: Map<number, number>
  localHits: Record<App, boolean[]>
  redisHits: boolean[]
  stale: boolean[]
  ms: number[]
  dbReads: RateMeter
  redisReads: RateMeter
  dbErrors: number
  published: number
  redisWasDown: boolean
  pubsubWas: boolean
}

/** Product pages: a few are far more popular than the rest (a Zipf-like curve). Carts: each user reads their own. */
const weights = Array.from({ length: CATALOGUE }, (_, k) => 1 / (k + 1))
const total = weights.reduce((a, b) => a + b, 0)

function pickKey(mode: string, rand: () => number) {
  if (mode === 'user') return Math.floor(rand() * USERS)
  let r = rand() * total
  for (let k = 0; k < CATALOGUE; k++) {
    r -= weights[k]
    if (r <= 0) return k
  }
  return CATALOGUE - 1
}

/** The Redis key a number stands for: product:42 is the most popular product page. */
export const keyName = (mode: string, k: number) => (mode === 'user' ? `cart:user:${1000 + k}` : `product:${(k * 37 + 42) % 1000}`)

const push = <T>(xs: T[], x: T, max: number) => {
  xs.push(x)
  if (xs.length > max) xs.shift()
}

function emptyLocals(): Record<App, Map<number, Entry>> {
  return { app1: new Map(), app2: new Map(), app3: new Map() }
}

function fresh(mode: string): S {
  return {
    acc: { t: 0 },
    wacc: { t: 0 },
    rr: 0,
    mode,
    locals: emptyLocals(),
    redis: new Map(),
    db: new Map(),
    localHits: { app1: [], app2: [], app3: [] },
    redisHits: [],
    stale: [],
    ms: [],
    dbReads: new RateMeter(),
    redisReads: new RateMeter(),
    dbErrors: 0,
    published: 0,
    redisWasDown: false,
    pubsubWas: false,
  }
}

const ip = (app: App) => `10.0.1.1${APPS.indexOf(app) + 1}`

function setLocal(s: S, app: App, key: number, v: number, ctx: SimContext) {
  const map = s.locals[app]
  map.delete(key)
  map.set(key, { v, exp: ctx.time + p(ctx.params, 'localTtl', 30) })
  while (map.size > LOCAL_MAX) map.delete(map.keys().next().value!)
}

function read(s: S, ctx: SimContext) {
  const app = APPS[s.rr++ % APPS.length]
  const key = pickKey(s.mode, () => ctx.rand())
  const name = keyName(s.mode, key)
  const now = s.db.get(key) ?? 0
  const localOn = p(ctx.params, 'local', true)
  const redisUp = !ctx.failed.has('redis')
  const dbDown = ctx.failed.has('db')
  const map = s.locals[app]

  let entry = localOn ? map.get(key) : undefined
  if (entry && entry.exp <= ctx.time) {
    map.delete(key)
    entry = undefined
  }
  if (localOn) push(s.localHits[app], Boolean(entry), 40)

  if (entry) {
    map.delete(key)
    map.set(key, entry) // most recently used
    const stale = entry.v < now
    push(s.stale, stale, 100)
    push(s.ms, LOCAL_MS, 60)
    ctx.emit({ hops: ['client', app], color: COLORS.request, back: true, backColor: stale ? COLORS.miss : COLORS.hit })
    if (stale && ctx.rand() < 0.5) ctx.log(app, `${clock(ctx.time)} WARN  [cache] local hit ${name} v${entry.v}, the database has v${now}: stale copy served`, 'warn')
    return
  }

  if (redisUp) {
    s.redisReads.mark(ctx.time)
    const held = s.redis.get(key)
    push(s.redisHits, held !== undefined, 60)
    if (held !== undefined) {
      push(s.stale, held < now, 100)
      push(s.ms, REDIS_MS, 60)
      if (localOn) setLocal(s, app, key, held, ctx)
      ctx.emit({ hops: ['client', app, 'redis'], color: COLORS.request, back: true, backColor: COLORS.hit })
      if (ctx.rand() < 0.08) ctx.log('redis', `${(1763467200 + ctx.time).toFixed(6)} [0 ${ip(app)}:52344] "GET" "${name}"`, 'info')
      return
    }
  }

  // Both layers missed: the database.
  ctx.emit({
    hops: ['client', app, 'db'],
    color: COLORS.request,
    back: true,
    backColor: COLORS.miss,
    dropAt: dbDown ? 2 : undefined,
    meta: { kind: 'miss' },
  })
  if (dbDown) {
    push(s.ms, (redisUp ? REDIS_MS : 0) + DB_MS, 60)
    return
  }
  push(s.stale, false, 100)
  push(s.ms, (redisUp ? REDIS_MS : 0) + DB_MS, 60)
  if (redisUp) {
    s.redis.set(key, now)
    ctx.emit({ hops: [app, 'redis'], color: COLORS.sync, delay: 0.9 })
  }
  if (localOn) setLocal(s, app, key, now, ctx)
  if (ctx.rand() < 0.15) ctx.log('db', `${clock(ctx.time)}.204 UTC [3121] LOG:  duration: ${num(DB_MS - 0.3 + ctx.rand() * 0.6, 3)} ms  statement: SELECT * FROM ${s.mode === 'user' ? 'carts WHERE user_id' : 'products WHERE id'} = ${name.split(':').pop()}`, 'info')
}

function write(s: S, ctx: SimContext) {
  // Staff change the prices of the 10 products on the front page, the popular ones; a shopper changes their own cart.
  const key = Math.floor(ctx.rand() * (s.mode === 'user' ? USERS : ON_SALE))
  const name = keyName(s.mode, key)
  if (ctx.failed.has('db')) {
    ctx.emit({ hops: ['admin', 'app1', 'db'], color: COLORS.write, dropAt: 2 })
    return
  }
  const v = (s.db.get(key) ?? 0) + 1
  s.db.set(key, v)
  ctx.emit({ hops: ['admin', 'app1', 'db'], color: COLORS.write })
  // The writer's own copy goes at once; Redis loses the key, so its next read comes from the database.
  s.locals.app1.delete(key)
  const redisUp = !ctx.failed.has('redis')
  if (redisUp) {
    s.redis.delete(key)
    ctx.emit({ hops: ['app1', 'redis'], color: COLORS.write, delay: 0.6 })
  }
  ctx.log('app1', `${clock(ctx.time)} INFO  [admin] ${s.mode === 'user' ? 'cart changed' : 'price changed'}: ${name} now v${v}; DEL ${name}${p(ctx.params, 'pubsub', false) && redisUp ? `; PUBLISH cache:invalidate ${name}` : ''}`, 'info')
  if (p(ctx.params, 'pubsub', false) && redisUp) {
    s.published++
    // Redis delivers a message to every subscriber in well under a millisecond: the copies go at once, and the
    // packets show the messages on their way.
    for (const app of ['app2', 'app3'] as const) {
      if (s.locals[app].delete(key)) ctx.log(app, `${clock(ctx.time)} INFO  [cache] message on cache:invalidate: ${name}, local copy dropped`, 'ok')
      ctx.emit({ hops: ['redis', app], color: COLORS.sync, delay: 0.6 })
    }
  }
}

export const multiLevelCache: Scenario<S> = {
  init: (_scene, params) => fresh(String(params.data ?? 'catalogue')),

  tick(s, ctx, dt) {
    const mode = p(ctx.params, 'data', 'catalogue')
    if (mode !== s.mode) {
      // A different kind of data: the caches start empty, and so do the numbers.
      Object.assign(s, fresh(mode), { acc: s.acc, wacc: s.wacc, dbReads: s.dbReads, redisReads: s.redisReads, dbErrors: s.dbErrors })
    }
    if (!p(ctx.params, 'local', true)) for (const app of APPS) s.locals[app].clear()

    const pubsub = p(ctx.params, 'pubsub', false)
    if (pubsub && !s.pubsubWas) {
      // Listening for invalidations is new code: a rolling deploy restarts each server, and its memory starts empty.
      for (const app of APPS) {
        s.locals[app].clear()
        ctx.log(app, `${clock(ctx.time)} INFO  [cache] restarted with SUBSCRIBE cache:invalidate: local cache empty`, 'ok')
      }
    }
    s.pubsubWas = pubsub

    const redisDown = ctx.failed.has('redis')
    if (redisDown && !s.redisWasDown) {
      s.redis.clear() // it comes back empty, like a restarted Redis without persistence
      for (const app of APPS) ctx.log(app, `${clock(ctx.time)} ERROR [cache] Redis connection lost (ECONNREFUSED 10.0.1.20:6379): local cache only, misses go to PostgreSQL`, 'err')
    }
    if (!redisDown && s.redisWasDown) ctx.log('redis', `1:M ${clock(ctx.time)}.001 * Ready to accept connections tcp`, 'ok')
    s.redisWasDown = redisDown

    every(s.acc, p(ctx.params, 'rps', 6) * ctx.traffic, dt, () => read(s, ctx))
    every(s.wacc, p(ctx.params, 'writes', 6) / 60, dt, () => write(s, ctx))
  },

  onArrive(s, trip, ctx, dropped) {
    if (trip.meta?.kind === 'miss') {
      if (dropped) s.dbErrors++
      else s.dbReads.mark(ctx.time)
    }
  },

  stats(s, ctx): Stat[] {
    const rate = (xs: boolean[]) => (xs.length ? xs.filter(Boolean).length / xs.length : 0)
    const localOn = p(ctx.params, 'local', true)
    const out: Stat[] = []
    for (const app of APPS) {
      const r = rate(s.localHits[app])
      out.push({
        node: app,
        label: 'Local hit rate',
        value: localOn && s.localHits[app].length ? pct(r) : localOn ? '–' : 'off',
        num: localOn ? Math.round(r * 100) : 0,
        tone: !localOn ? 'neutral' : r > 0.5 ? 'good' : r < 0.2 ? 'bad' : 'neutral',
      })
      out.push({ node: app, label: 'Local items', value: `${s.locals[app].size} / ${LOCAL_MAX}` })
    }
    const rh = rate(s.redisHits)
    const avg = s.ms.length ? s.ms.reduce((a, b) => a + b, 0) / s.ms.length : 0
    const stale = rate(s.stale)
    out.push(
      { node: 'redis', label: 'Redis hit rate', value: s.redisHits.length ? pct(rh) : '–', num: Math.round(rh * 100), tone: rh > 0.8 ? 'good' : rh < 0.4 ? 'bad' : 'neutral' },
      { node: 'redis', label: 'Redis reads / s', value: num(s.redisReads.rate(ctx.time)), num: s.redisReads.rate(ctx.time) },
      { node: 'db', label: 'Database reads / s', value: num(s.dbReads.rate(ctx.time)), num: s.dbReads.rate(ctx.time) },
      { node: 'client', label: 'Average fetch time', value: `${avg.toFixed(2)} ms`, num: Math.round(avg * 100) / 100, tone: avg < 0.6 ? 'good' : avg > 2 ? 'bad' : 'neutral' },
      { node: 'client', label: 'Stale pages', value: s.stale.length ? pct(stale) : '–', num: Math.round(stale * 100), tone: stale > 0.05 ? 'bad' : 'good' },
    )
    if (s.dbErrors) out.push({ node: 'db', label: 'Failed reads', value: String(s.dbErrors), tone: 'bad' })
    return out
  },

  config(s, ctx): ConfigFile[] {
    const ttl = p(ctx.params, 'localTtl', 30)
    const local = p(ctx.params, 'local', true)
    const pubsub = p(ctx.params, 'pubsub', false)
    const app: ConfigFile = {
      node: 'app1',
      path: '/srv/shop/src/cache.js',
      text: [
        "import { LRUCache } from 'lru-cache'",
        "import { createClient } from 'redis'",
        '',
        `// Layer 1: this process's own memory. ${local ? 'On' : 'Off: every read goes to Redis'}.`,
        `const local = new LRUCache({ max: ${LOCAL_MAX}, ttl: ${ttl * 1000} }) // ${ttl} s`,
        "const redis = createClient({ url: 'redis://10.0.1.20:6379' })",
        '',
        'export async function get(key, loadFromDb) {',
        '  const hit = local.get(key)            // ~100 ns, no network',
        '  if (hit) return hit',
        '  let value = JSON.parse(await redis.get(key)) // ~1 ms round trip',
        '  if (!value) {',
        '    value = await loadFromDb()          // ~5 ms',
        "    await redis.set(key, JSON.stringify(value), { EX: 600 })",
        '  }',
        '  local.set(key, value)',
        '  return value',
        '}',
        '',
        'export async function invalidate(key) {',
        '  local.delete(key)',
        '  await redis.del(key)                  // first the shared copy',
        pubsub ? "  await redis.publish('cache:invalidate', key) // then every server's own" : "  // the other servers' copies live on until their TTL runs out",
        '}',
        ...(pubsub
          ? ['', '// Every server listens, on a connection of its own.', 'const sub = redis.duplicate()', 'await sub.connect()', "await sub.subscribe('cache:invalidate', (key) => local.delete(key))"]
          : []),
      ].join('\n'),
    }
    return [
      app,
      {
        node: 'redis',
        path: '/etc/redis/redis.conf',
        text: [
          'bind 10.0.1.20',
          'port 6379',
          'maxmemory 4gb',
          'maxmemory-policy allkeys-lru',
          '# A cache, not the source of truth: no snapshots to disk.',
          'save ""',
          'appendonly no',
          `# Pub/sub channel cache:invalidate: ${pubsub ? `${APPS.length} subscribers, ${s.published} messages so far` : 'not used'}`,
        ].join('\n'),
      },
    ]
  },

  onCommand(s, id, ctx) {
    const redisUp = !ctx.failed.has('redis')
    if (!redisUp && id !== 'local') {
      ctx.print('Could not connect to Redis at 10.0.1.20:6379: Connection refused', 'err')
      ctx.print('(Redis is down. The app servers still answer from their own memory, and send misses to PostgreSQL.)', 'info')
      return
    }
    if (id === 'info') {
      const hits = s.redisHits.filter(Boolean).length
      ctx.print('# Stats (last 60 reads that reached Redis)')
      ctx.print(`keyspace_hits:${hits}`)
      ctx.print(`keyspace_misses:${s.redisHits.length - hits}`)
      ctx.print(`instantaneous_ops_per_sec:${Math.round(s.redisReads.rate(ctx.time))}`)
      ctx.print(`pubsub_channels:${p(ctx.params, 'pubsub', false) ? 1 : 0}`)
      ctx.print(`# Keys held: ${s.redis.size}. Reads answered from the servers' own memory never show up here.`, 'info')
      return
    }
    if (id === 'numsub') {
      const on = p(ctx.params, 'pubsub', false)
      ctx.print('1) "cache:invalidate"')
      ctx.print(`2) (integer) ${on ? APPS.length : 0}`)
      ctx.print(on ? 'Every app server is listening: a PUBLISH reaches all three.' : 'Nobody is listening: turn on Invalidate over pub/sub.', on ? 'ok' : 'warn')
      return
    }
    if (id === 'publish') {
      const key = 0
      const on = p(ctx.params, 'pubsub', false)
      let dropped = 0
      if (on && s.mode === 'catalogue') for (const app of APPS) if (s.locals[app].delete(key)) dropped++
      ctx.print(`(integer) ${on ? APPS.length : 0}`)
      ctx.print(on ? `Delivered to ${APPS.length} subscribers. ${dropped} of them held ${keyName('catalogue', key)} and dropped it.` : 'Delivered to 0 subscribers: no server is listening, so every local copy stays.', on ? 'ok' : 'warn')
      return
    }
    if (id === 'local') {
      ctx.print('[')
      for (const app of APPS) {
        const hits = s.localHits[app]
        const r = hits.length ? hits.filter(Boolean).length / hits.length : 0
        ctx.print(`  { "server": "${app.replace('app', 'app-')}", "entries": ${s.locals[app].size}, "max": ${LOCAL_MAX}, "hitRate": ${num(r, 2)} },`)
      }
      ctx.print(']')
      const copies = APPS.filter((a) => s.locals[a].has(0)).length
      ctx.print(`${keyName(s.mode, 0)} is held by ${copies} of ${APPS.length} servers: one copy per server that read it.`, 'info')
    }
  },
}
