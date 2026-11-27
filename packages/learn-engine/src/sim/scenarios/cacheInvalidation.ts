import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Cache invalidation: the shop's product pages are read from Redis with cache-aside (see Caching), and the shop's
 * staff change prices in MySQL. The question is how the cached copy is kept right when a price changes.
 *
 * Products: 30 of them, product:40 to product:69, read on a Zipf-like curve (product:40 most). The cache has room for
 * all 30, so a key only leaves it when it is deleted, or when its TTL runs out.
 *
 * Price edits come as sessions: a member of staff opens a product and saves SAVES times, GAP s apart (the price, a
 * correction, the stock count). A session starts every 1 / SESSIONS s, half of them on a best seller (picked on the
 * same curve as the reads) and half on any product. With "Price script writes to the
 * database" on, half the sessions come from a script that writes straight to MySQL, past the app.
 *
 * What happens after a commit:
 *   invalidate from app code: the app deletes the key (or, with "Update the cache", sets the new value) right after
 *     its COMMIT. A write that did not go through the app (the script) is never invalidated: a lost invalidation.
 *   invalidate from the binlog: a Debezium connector reads every commit from MySQL's binlog, publishes it to Kafka, and
 *     an invalidator deletes (or sets) the key, in commit order, CDC_LAG s after the commit. Any write is seen.
 *
 * The race. A read that misses reads the row and then sets the cache. Normally that is one instant here. With "Slow
 * requests" on, 6 fills in 10 stall STALL s between reading the row and the SET (a GC pause, a slow network). If the
 * price changes and the key is deleted in that gap, the late SET puts the old price back, and it stays until the next
 * change or the TTL. With "Update the cache", 6 updates in 10 stall too, so two updates can land out of order.
 *
 * Lease: on a miss the cache hands out a token; a delete or an update of the key voids it; a SET with a void token,
 * or for a key that is already filled, is refused. Late fills can then never put an old value back.
 */
const KEYS = 30
const FIRST_ID = 40
const SESSIONS = 0.3
const GAP = 1.2
const SAVES = 3
const STALL = 4
const STALL_SHARE = 0.6
const SCRIPT_SHARE = 0.5
const CDC_LAG = 0.5
const DEL_DELAY = 0.05

type Ev =
  | { at: number; kind: 'commit'; key: number; via: 'app' | 'script' }
  | { at: number; kind: 'fill'; key: number; ver: number; gen: number }
  | { at: number; kind: 'del'; key: number }
  | { at: number; kind: 'wset'; key: number; ver: number }

interface Entry {
  ver: number
  setAt: number
}

interface S {
  readAcc: { t: number }
  sessAcc: { t: number }
  /** Version of each product's row in MySQL. */
  db: number[]
  /** commits[k][v]: the time version v of product k was committed. */
  commits: number[][]
  cache: Map<number, Entry>
  /** Lease generation per key: bumped by every delete or update. */
  gen: number[]
  events: Ev[]
  /** Commits the binlog connector has not delivered yet. */
  binlog: { key: number; ver: number; at: number }[]
  reads: { hit: boolean; stale: boolean }[]
  dbReads: RateMeter
  staleSets: number
  refused: number
  lost: number
  failedReads: number
}

const id = (k: number) => FIRST_ID + k
const price = (k: number, v: number) => (9.99 + ((k * 7) % 40) + (k === 2 ? 20 : 0) - v * 0.5 + (v % 2 ? 0.25 : 0)).toFixed(2)

const weights = Array.from({ length: KEYS }, (_, k) => 1 / (k + 1))
const total = weights.reduce((a, b) => a + b, 0)
function pickKey(rand: () => number) {
  let r = rand() * total
  for (let k = 0; k < KEYS; k++) {
    r -= weights[k]
    if (r <= 0) return k
  }
  return KEYS - 1
}

const settings = (ctx: SimContext) => ({
  onWrite: p(ctx.params, 'onWrite', 'delete'),
  source: p(ctx.params, 'source', 'app'),
  stalls: p(ctx.params, 'stalls', false),
  lease: p(ctx.params, 'lease', false),
  ttl: p(ctx.params, 'ttl', 0),
  script: p(ctx.params, 'script', false),
})

const cacheUp = (ctx: SimContext) => !ctx.failed.has('cache')
const binlogUp = (ctx: SimContext) => !ctx.failed.has('cdc') && !ctx.failed.has('kafka') && !ctx.failed.has('inv')

/** The entry for a key, or undefined if it is absent or its TTL has run out. */
function live(s: S, ctx: SimContext, k: number) {
  const e = s.cache.get(k)
  if (!e) return undefined
  const ttl = settings(ctx).ttl
  if (ttl > 0 && ctx.time - e.setAt >= ttl) {
    s.cache.delete(k)
    return undefined
  }
  return e
}

function staleKeys(s: S, ctx: SimContext) {
  const out: { k: number; since: number }[] = []
  for (const k of [...s.cache.keys()]) {
    const e = live(s, ctx, k)
    if (e && e.ver < s.db[k]) out.push({ k, since: s.commits[k][e.ver + 1] ?? ctx.time })
  }
  return out
}

function setValue(s: S, ctx: SimContext, k: number, ver: number, who: string) {
  s.cache.set(k, { ver, setAt: ctx.time })
  if (ver < s.db[k]) {
    s.staleSets++
    ctx.log('cache', `"SET" "product:${id(k)}" v${ver} from ${who}, but the database is at v${s.db[k]}: an old price is back`, 'err')
  }
}

function invalidate(s: S, ctx: SimContext, k: number, ver: number, fromBinlog: boolean) {
  if (!cacheUp(ctx)) return
  const { onWrite } = settings(ctx)
  s.gen[k]++
  if (onWrite === 'update') {
    setValue(s, ctx, k, ver, fromBinlog ? 'the invalidator' : 'a writer')
    ctx.emit({ hops: fromBinlog ? ['inv', 'cache'] : ['app', 'cache'], color: COLORS.write })
  } else {
    s.cache.delete(k)
    ctx.emit({ hops: fromBinlog ? ['inv', 'cache'] : ['app', 'cache'], color: COLORS.write })
  }
}

function run(s: S, ctx: SimContext, ev: Ev) {
  const set = settings(ctx)
  const k = ev.key
  if (ev.kind === 'commit') {
    const writer = ev.via === 'app' ? ['admin', 'app', 'db'] : ['script', 'db']
    if (ctx.failed.has('db')) {
      ctx.emit({ hops: writer, color: COLORS.write, dropAt: writer.length - 1 })
      return
    }
    s.db[k]++
    s.commits[k][s.db[k]] = ctx.time
    ctx.emit({ hops: writer, color: COLORS.write })
    ctx.log('db', `UPDATE products SET price = ${price(k, s.db[k])}, version = ${s.db[k]} WHERE id = ${id(k)}; -- ${ev.via === 'app' ? 'shop app' : 'price script'}`)
    if (set.source === 'binlog') {
      s.binlog.push({ key: k, ver: s.db[k], at: ctx.time })
      return
    }
    if (ev.via === 'script') {
      s.lost++
      ctx.log('app', `product:${id(k)} changed in MySQL by the price script: the app never saw it, nothing deleted the key`, 'warn')
      return
    }
    if (set.onWrite === 'update') {
      const stalled = set.stalls && ctx.rand() < STALL_SHARE
      s.events.push({ at: ctx.time + (stalled ? STALL : DEL_DELAY), kind: 'wset', key: k, ver: s.db[k] })
    } else s.events.push({ at: ctx.time + DEL_DELAY, kind: 'del', key: k })
    return
  }
  if (ev.kind === 'del') {
    invalidate(s, ctx, k, s.db[k], false)
    ctx.log('app', `COMMIT product ${id(k)}, then DEL product:${id(k)}`)
    return
  }
  if (ev.kind === 'wset') {
    if (!cacheUp(ctx)) return
    s.gen[k]++
    setValue(s, ctx, k, ev.ver, 'a writer')
    ctx.emit({ hops: ['app', 'cache'], color: COLORS.write })
    return
  }
  // A late fill.
  fill(s, ctx, k, ev.ver, ev.gen, true)
}

function fill(s: S, ctx: SimContext, k: number, ver: number, gen: number, late: boolean) {
  if (!cacheUp(ctx)) return
  if (settings(ctx).lease && (gen !== s.gen[k] || live(s, ctx, k))) {
    s.refused++
    ctx.log('cache', `SET product:${id(k)} v${ver} refused: its lease was voided by a change`, 'ok')
    ctx.emit({ hops: ['app', 'cache'], color: COLORS.error, dropAt: 1 })
    return
  }
  setValue(s, ctx, k, ver, late ? 'a reader that stalled' : 'a reader')
  ctx.emit({ hops: ['app', 'cache'], color: COLORS.sync })
}

function read(s: S, ctx: SimContext) {
  const k = pickKey(() => ctx.rand())
  const remember = (hit: boolean, stale: boolean) => {
    s.reads.push({ hit, stale })
    if (s.reads.length > 200) s.reads.shift()
  }
  const e = cacheUp(ctx) ? live(s, ctx, k) : undefined
  if (e) {
    const stale = e.ver < s.db[k]
    remember(true, stale)
    ctx.emit({ hops: ['shoppers', 'app', 'cache'], color: COLORS.request, back: true, backColor: stale ? COLORS.dns : COLORS.hit })
    return
  }
  if (ctx.failed.has('db')) {
    s.failedReads++
    remember(false, false)
    ctx.emit({ hops: ['shoppers', 'app', 'db'], color: COLORS.request, dropAt: 2 })
    return
  }
  s.dbReads.mark(ctx.time)
  remember(false, false)
  ctx.emit({ hops: ['shoppers', 'app', 'db'], color: COLORS.request, back: true, backColor: COLORS.miss })
  const ver = s.db[k]
  const gen = s.gen[k]
  if (settings(ctx).stalls && ctx.rand() < STALL_SHARE) {
    s.events.push({ at: ctx.time + STALL, kind: 'fill', key: k, ver, gen })
    ctx.log('app', `product:${id(k)}: read v${ver} from MySQL, then paused for ${STALL} s before the SET`, 'warn')
  } else fill(s, ctx, k, ver, gen, false)
}

export const cacheInvalidation: Scenario<S> = {
  init: () => ({
    readAcc: { t: 0 },
    sessAcc: { t: 0 },
    db: Array(KEYS).fill(0),
    commits: Array.from({ length: KEYS }, () => [0]),
    cache: new Map(),
    gen: Array(KEYS).fill(0),
    events: [],
    binlog: [],
    reads: [],
    dbReads: new RateMeter(),
    staleSets: 0,
    refused: 0,
    lost: 0,
    failedReads: 0,
  }),

  tick(s, ctx, dt) {
    const set = settings(ctx)
    if (!cacheUp(ctx)) s.cache.clear()

    every(s.sessAcc, SESSIONS, dt, () => {
      // Half the edits are to best sellers (a promotion), half to any product.
      const k = ctx.rand() < 0.5 ? pickKey(() => ctx.rand()) : Math.floor(ctx.rand() * KEYS)
      const via = set.script && ctx.rand() < SCRIPT_SHARE ? 'script' : 'app'
      for (let i = 0; i < SAVES; i++) s.events.push({ at: ctx.time + i * GAP, kind: 'commit', key: k, via })
    })

    // Due events, in time order.
    s.events.sort((a, b) => a.at - b.at)
    while (s.events.length && s.events[0].at <= ctx.time) run(s, ctx, s.events.shift()!)

    // The binlog connector delivers commits in order, CDC_LAG after each; while any of its parts is down it holds them.
    if (binlogUp(ctx)) {
      while (s.binlog.length && s.binlog[0].at + CDC_LAG <= ctx.time) {
        const c = s.binlog.shift()!
        ctx.emit({ hops: ['db', 'cdc', 'kafka', 'inv'], color: COLORS.sync, speed: 2 })
        ctx.log('cdc', `binlog: UPDATE products id=${id(c.key)} version=${c.ver} -> topic shop.products`)
        invalidate(s, ctx, c.key, c.ver, true)
      }
    }

    every(s.readAcc, p(ctx.params, 'rps', 6) * ctx.traffic, dt, () => read(s, ctx))
  },

  stats(s, ctx) {
    const set = settings(ctx)
    const recent = s.reads.slice(-100)
    const hit = recent.length ? recent.filter((r) => r.hit).length / recent.length : 0
    const stale = s.reads.length ? s.reads.filter((r) => r.stale).length / s.reads.length : 0
    const keys = staleKeys(s, ctx)
    const longest = keys.reduce((m, x) => Math.max(m, ctx.time - x.since), 0)
    const lag = s.binlog.length ? ctx.time - s.binlog[0].at : 0
    const out: Stat[] = [
      { node: 'cache', label: 'Hit rate', value: recent.length ? `${Math.round(hit * 100)}%` : '–', num: Math.round(hit * 100), tone: hit > 0.7 ? 'good' : hit < 0.4 ? 'bad' : 'neutral' },
      { node: 'cache', label: 'Stale reads', value: `${num(stale * 100, 1)}%`, num: Math.round(stale * 1000) / 10, tone: stale > 0.02 ? 'bad' : 'good' },
      { node: 'cache', label: 'Stale keys now', value: String(keys.length), num: keys.length, tone: keys.length ? 'bad' : 'good' },
      { node: 'cache', label: 'Longest stale', value: `${Math.round(longest)} s`, num: Math.round(longest), tone: longest > 10 ? 'bad' : 'neutral' },
      { node: 'app', label: 'Stale sets', value: String(s.staleSets), num: s.staleSets, tone: s.staleSets ? 'bad' : 'good' },
      { node: 'cache', label: 'Fills refused', value: String(s.refused), num: s.refused },
      { node: 'app', label: 'Lost invalidations', value: String(s.lost), num: s.lost, tone: s.lost ? 'bad' : 'good' },
      { node: 'db', label: 'Database reads / s', value: num(s.dbReads.rate(ctx.time)), num: s.dbReads.rate(ctx.time) },
    ]
    if (set.source === 'binlog') out.push({ node: 'cdc', label: 'Binlog lag', value: `${num(lag, 1)} s`, num: Math.round(lag * 10) / 10, tone: lag > 3 ? 'bad' : 'good' })
    if (s.failedReads) out.push({ node: 'db', label: 'Failed reads', value: String(s.failedReads), tone: 'bad' })
    return out
  },

  loads: (s) => ({ kafka: Math.min(1, s.binlog.length / 20) }),

  config(_s, ctx) {
    const set = settings(ctx)
    const files: ConfigFile[] = [
      {
        node: 'app',
        path: '/srv/shop/config/cache.yml',
        text: [
          '# How the shop app keeps product:* in Redis right',
          'read: cache-aside',
          `on_write: ${set.onWrite === 'delete' ? 'delete   # DEL product:<id> after COMMIT' : 'update   # SET product:<id> <new row> after COMMIT'}`,
          `invalidate_from: ${set.source === 'binlog' ? 'binlog   # the app does nothing; the invalidator does' : 'app      # right after each COMMIT in the app'}`,
          `ttl_seconds: ${set.ttl || 'none   # entries never expire'}`,
          `lease: ${set.lease ? 'on      # a fill is refused if the key changed since the miss' : 'off'}`,
        ].join('\n'),
      },
      {
        node: 'cache',
        path: '/etc/redis/redis.conf',
        text: ['bind 10.0.1.20', 'port 6379', 'maxmemory 2gb', 'maxmemory-policy allkeys-lru', 'appendonly no   # a cache: the database has the truth'].join('\n'),
      },
    ]
    if (set.source === 'binlog')
      files.push({
        node: 'cdc',
        path: '/etc/kafka-connect/products-cdc.json',
        text: JSON.stringify(
          {
            name: 'products-cdc',
            config: {
              'connector.class': 'io.debezium.connector.mysql.MySqlConnector',
              'database.hostname': 'products-db',
              'database.server.id': '5401',
              'topic.prefix': 'shop',
              'table.include.list': 'shop.products',
            },
          },
          null,
          2,
        ),
      })
    return files
  },

  onCommand(s, cmd, ctx) {
    const k = 2
    if (cmd === 'get') {
      const e = cacheUp(ctx) ? live(s, ctx, k) : undefined
      if (!cacheUp(ctx)) ctx.print('Could not connect to Redis at 10.0.1.20:6379: Connection refused', 'err')
      else if (!e) ctx.print('(nil)', 'warn')
      else ctx.print(`"{\\"id\\":${id(k)},\\"name\\":\\"Kettle\\",\\"price\\":${price(k, e.ver)},\\"version\\":${e.ver}}"`, e.ver < s.db[k] ? 'warn' : 'ok')
      if (e && e.ver < s.db[k]) ctx.print(`# the database is at version ${s.db[k]}: this copy is stale`, 'warn')
      return
    }
    if (cmd === 'select') {
      if (ctx.failed.has('db')) {
        ctx.print("ERROR 2003 (HY000): Can't connect to MySQL server on 'products-db:3306'", 'err')
        return
      }
      ctx.print('+----+--------+-------+---------+')
      ctx.print('| id | name   | price | version |')
      ctx.print('+----+--------+-------+---------+')
      ctx.print(`| ${id(k)} | Kettle | ${price(k, s.db[k])} | ${String(s.db[k]).padStart(7)} |`)
      ctx.print('+----+--------+-------+---------+')
      ctx.print('1 row in set (0.00 sec)')
      return
    }
    if (cmd === 'ttl') {
      const e = cacheUp(ctx) ? live(s, ctx, k) : undefined
      const ttl = settings(ctx).ttl
      ctx.print(!e ? '(integer) -2' : ttl > 0 ? `(integer) ${Math.max(0, Math.ceil(ttl - (ctx.time - e.setAt)))}` : '(integer) -1')
      ctx.print(!e ? '# -2: the key is not in the cache' : ttl > 0 ? '# seconds left before Redis drops it' : '# -1: no expiry; it stays until deleted or evicted', 'info')
      return
    }
    if (cmd === 'check') {
      const keys = staleKeys(s, ctx)
      const sampled = [...s.cache.keys()].length
      ctx.print(`${clock(ctx.time)} checked ${sampled} cached keys against MySQL`)
      for (const x of keys) ctx.print(`  product:${id(x.k)}  cache v${s.cache.get(x.k)!.ver}, db v${s.db[x.k]}, stale for ${num(ctx.time - x.since, 0)} s`, 'warn')
      ctx.print(keys.length ? `${keys.length} stale of ${sampled}` : `0 stale of ${sampled}: every cached price matches the database`, keys.length ? 'warn' : 'ok')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
