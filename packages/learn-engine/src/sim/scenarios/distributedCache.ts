import type { Params } from '../../types'
import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p, pct, travelTime } from '../types'

/**
 * Distributed caches: the shop's product cache spread over four Redis nodes (a fifth can be added), with
 * cache-aside reads in front of PostgreSQL. Each packet stands for SCALE thousand reads, so 40k reads/s is
 * 8 packets a second. The cache has been running all day: every node starts with its most popular keys.
 *
 * Key placement, one of four:
 *   modulo   hash(key) % N in the app's client library
 *   ring     consistent hashing (a ketama-style ring, VNODES points per node) in the client library
 *   proxy    the same ring, but in a proxy (Envoy's Redis proxy) the app sends every read to
 *   cluster  Redis Cluster: CRC16(key) % 16384 picks a hash slot, each node owns a range of slots, and the
 *            client keeps a copy of the slot map. A read for a slot that moved gets MOVED (the client then
 *            reloads its map) or, while the slot is migrating, ASK. Adding a node migrates slots with their keys.
 *
 * Failures. A node that goes down loses its memory. Without a replica: in the client and proxy modes, reads to
 * it time out and fall back to the database until the client ejects it after EJECT seconds; its keys then hash
 * to the others (cold for them). In Redis Cluster its slots answer CLUSTERDOWN (cluster-require-full-coverage no,
 * so only those slots). With "Replica for each node", the replica has a copy: after FAILOVER seconds it is
 * promoted and serves the same keys warm. A primary that comes back rejoins as the replica. Node 5 has none.
 *
 * Memory: each node holds KEYS_PER_GB keys per GB of maxmemory and evicts the least recently used key when full.
 */
const SHARDS = ['c1', 'c2', 'c3', 'c4', 'c5']
const REPLICAS = ['r1', 'r2', 'r3', 'r4']
const IP = ['10.0.4.11', '10.0.4.12', '10.0.4.13', '10.0.4.14', '10.0.4.15']
const RIP = ['10.0.4.21', '10.0.4.22', '10.0.4.23', '10.0.4.24']
const KEYS = 300
const SCALE = 5
/** Reads worked out per dot: the numbers count all of them, the stage draws the first. So the numbers are steady. */
const SUB = 4
/** Thousands of reads one counted read stands for. */
const UNIT = SCALE / SUB
/** How lopsided reads are: product k is read in proportion to 1 / k^ZIPF. */
const ZIPF = 0.8
/** Seconds of reads each node's Reads / s counts: a node sees only a couple of dots a second. */
const RATE_WINDOW = 8
const KEYS_PER_GB = 6
const VNODES = 100
const SLOTS = 16384
const [EJECT, FAILOVER, MIGRATE] = [2, 3, 6]
const DB_LIMIT = 20
const HIT_WINDOW = 320

type Placement = 'modulo' | 'ring' | 'proxy' | 'cluster'

/** FNV-1a plus a murmur3 finaliser, so near-identical strings land far apart. */
function hash(str: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/** CRC16-CCITT (XMODEM), the function Redis Cluster uses for key slots. */
function crc16(str: string) {
  let crc = 0
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}

const keyName = (k: number) => `product:${k + 1}`
const KEY_HASH = Array.from({ length: KEYS }, (_, k) => hash(keyName(k)))
const KEY_SLOT = Array.from({ length: KEYS }, (_, k) => crc16(keyName(k)) % SLOTS)

/** Popular products are read far more often (Zipf): product:1 most of all. */
const CUMULATIVE = (() => {
  const out: number[] = []
  let sum = 0
  for (let k = 0; k < KEYS; k++) out.push((sum += 1 / (k + 1) ** ZIPF))
  return out.map((x) => x / sum)
})()
function pickKey(r: number) {
  let lo = 0
  let hi = KEYS - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (CUMULATIVE[mid] < r) lo = mid + 1
    else hi = mid
  }
  return lo
}

const rings = new Map<string, [number, number][]>()
function ringFor(live: number[]) {
  const id = live.join(',')
  let ring = rings.get(id)
  if (!ring) {
    ring = []
    for (const s of live) for (let v = 0; v < VNODES; v++) ring.push([hash(`${IP[s]}:6379-${v}`), s])
    ring.sort((a, b) => a[0] - b[0])
    rings.set(id, ring)
  }
  return ring
}
function onRing(h: number, live: number[]) {
  const ring = ringFor(live)
  let lo = 0
  let hi = ring.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ring[mid][0] < h) lo = mid + 1
    else hi = mid
  }
  return ring[lo % ring.length][1]
}

/** Slot table: four equal ranges; a fifth node takes the top fifth of each range, as `redis-cli --cluster rebalance` would. */
function slotTable(n: number) {
  const t = new Int8Array(SLOTS)
  const range = SLOTS / 4
  for (let s = 0; s < SLOTS; s++) {
    const owner = Math.floor(s / range)
    const offset = s - owner * range
    t[s] = n >= 5 && offset >= range - range / 5 ? 4 : owner
  }
  return t
}
const TABLES: Record<number, Int8Array> = { 4: slotTable(4), 5: slotTable(5) }

/** Share of keys that land on a different node when node 5 joins, for each placement. */
const MOVED: Record<Placement, number> = (() => {
  const sample = 4000
  const count = (f: (h: string, n: number) => number) => {
    let moved = 0
    for (let i = 0; i < sample; i++) if (f(`product:${i + 1}`, 4) !== f(`product:${i + 1}`, 5)) moved++
    return moved / sample
  }
  const ring = count((k, n) => onRing(hash(k), [0, 1, 2, 3, 4].slice(0, n)))
  return {
    modulo: count((k, n) => hash(k) % n),
    ring,
    proxy: ring,
    cluster: count((k, n) => TABLES[n][crc16(k) % SLOTS]),
  }
})()

interface Shard {
  data: Map<number, true>
  serving: 'c' | 'r'
  downSince: number | null
  /** The serving copy is down and there is nothing to fail over to: the memory is gone. */
  lost: boolean
}

interface S {
  acc: { t: number }
  shards: Shard[]
  ejected: Set<number>
  /** Redis Cluster: who owns each slot now, and the copy of that map the client holds. */
  slots: Int8Array
  map: Int8Array
  migration: { from: Int8Array; to: Int8Array; start: number; moving: number[]; done: number } | null
  lastN: number
  lastPlacement: Placement
  lastGb: number
  recent: boolean[]
  reads: Map<string, RateMeter>
  m: Record<'db' | 'evict' | 'errors' | 'redirects', RateMeter>
  dbFailed: number
}

const placementOf = (params: Params) => p(params, 'placement', 'ring') as Placement
const nodeCount = (params: Params) => (p(params, 'addNode', false) ? 5 : 4)
const capacity = (params: Params) => p(params, 'memory', 8) * KEYS_PER_GB
const partOf = (s: S, k: number) => (s.shards[k].serving === 'r' && k < 4 ? REPLICAS[k] : SHARDS[k])

/** Owner of a key for the current settings, among the nodes the client still uses. */
function ownerOf(s: S, key: number, params: Params): number | undefined {
  const placement = placementOf(params)
  if (placement === 'cluster') return s.slots[KEY_SLOT[key]]
  const live = [...Array(nodeCount(params)).keys()].filter((k) => !s.ejected.has(k))
  if (!live.length) return undefined
  if (placement === 'modulo') return live[KEY_HASH[key] % live.length]
  return onRing(KEY_HASH[key], live)
}

function insert(s: S, shard: number, key: number, params: Params, ctx: SimContext | null) {
  const data = s.shards[shard].data
  data.delete(key)
  data.set(key, true)
  const cap = capacity(params)
  while (data.size > cap) {
    data.delete(data.keys().next().value!)
    if (ctx) s.m.evict.mark(ctx.time)
  }
}

/** The cache has run all day: each node holds the most popular keys it owns, most popular most recent. */
function warm(s: S, params: Params) {
  for (let key = KEYS - 1; key >= 0; key--) {
    const owner = ownerOf(s, key, params)
    if (owner !== undefined) insert(s, owner, key, params, null)
  }
}

function fresh(params: Params): S {
  const n = nodeCount(params)
  const s: S = {
    acc: { t: 0 },
    shards: SHARDS.map(() => ({ data: new Map(), serving: 'c', downSince: null, lost: false })),
    ejected: new Set(),
    slots: TABLES[n].slice(),
    map: TABLES[n].slice(),
    migration: null,
    lastN: n,
    lastPlacement: placementOf(params),
    lastGb: p(params, 'memory', 8),
    recent: [],
    reads: new Map(),
    m: { db: new RateMeter(), evict: new RateMeter(), errors: new RateMeter(), redirects: new RateMeter() },
    dbFailed: 0,
  }
  warm(s, params)
  return s
}

const meter = (s: S, id: string) => {
  let m = s.reads.get(id)
  if (!m) s.reads.set(id, (m = new RateMeter()))
  return m
}

const redisLog = (ctx: SimContext, node: string, role: 'M' | 'S', text: string, tone: 'info' | 'ok' | 'warn' | 'err' = 'info') =>
  ctx.log(node, `1:${role} 18 Nov 2026 ${clock(ctx.time)}.${String(Math.floor((ctx.time % 1) * 1000)).padStart(3, '0')} ${tone === 'err' || tone === 'warn' ? '#' : '*'} ${text}`, tone)

/** Is the copy of this shard that serves reads down, and could the other copy take over? */
function health(s: S, k: number, ctx: SimContext) {
  const replicas = p(ctx.params, 'replicas', false) && k < 4
  const cDown = ctx.failed.has(SHARDS[k])
  const rDown = !replicas || ctx.failed.has(REPLICAS[k])
  const sh = s.shards[k]
  const down = sh.serving === 'c' ? cDown : rDown
  const other = sh.serving === 'c' ? !rDown : !cDown
  return { down, other, replicas }
}

function tickShards(s: S, ctx: SimContext) {
  const n = nodeCount(ctx.params)
  const placement = placementOf(ctx.params)
  for (let k = 0; k < SHARDS.length; k++) {
    const sh = s.shards[k]
    if (k >= n) {
      sh.downSince = null
      continue
    }
    if (!p(ctx.params, 'replicas', false) || k >= 4) {
      if (sh.serving === 'r') sh.serving = 'c'
    }
    const { down, other } = health(s, k, ctx)
    const part = partOf(s, k)
    if (!down) {
      if (sh.downSince !== null || sh.lost) {
        redisLog(ctx, part, 'M', sh.lost ? 'Ready to accept connections tcp (memory empty: no RDB file, cache is cold)' : 'Connection with primary restored', 'ok')
        if (s.ejected.delete(k)) ctx.log('app', `[cache] ${IP[k]}:6379 answers again: put back in the ${placement === 'modulo' ? 'node list' : 'ring'}`, 'ok')
      }
      sh.downSince = null
      sh.lost = false
      continue
    }
    if (sh.downSince === null) {
      sh.downSince = ctx.time
      if (other) redisLog(ctx, REPLICAS[k] === part ? SHARDS[k] : REPLICAS[k], 'S', `Connection with primary lost.`, 'warn')
      else if (placement === 'cluster') ctx.log('app', `[ioredis] CLUSTERDOWN: the slots of ${IP[k]}:6379 are not served; reads fall back to the database`, 'err')
      else ctx.log('app', `[cache] ${IP[k]}:6379 ETIMEDOUT: reads for its keys fall back to the database`, 'err')
    }
    if (other && ctx.time - sh.downSince >= FAILOVER) {
      sh.serving = sh.serving === 'c' ? 'r' : 'c'
      sh.downSince = null
      const now = partOf(s, k)
      redisLog(ctx, now, 'M', 'Failover election won. configEpoch set after successful failover: I am the primary now', 'ok')
      ctx.log('app', `[cache] node ${k + 1}: replica ${now === REPLICAS[k] ? RIP[k] : IP[k]} promoted; reads go there, warm`, 'ok')
      continue
    }
    if (!other) {
      if (sh.data.size) sh.data.clear()
      sh.lost = true
      if (placement !== 'cluster' && !s.ejected.has(k) && ctx.time - sh.downSince >= EJECT) {
        s.ejected.add(k)
        const left = n - s.ejected.size
        ctx.log('app', `[cache] ${IP[k]}:6379 marked dead after ${EJECT} s of timeouts: removed, ${left} node${left === 1 ? '' : 's'} left`, 'warn')
      }
    }
  }
}

function tickCluster(s: S, ctx: SimContext) {
  const n = nodeCount(ctx.params)
  if (placementOf(ctx.params) !== 'cluster') return
  const target = TABLES[n]
  if (!s.migration && n !== s.lastN) {
    const moving: number[] = []
    for (let slot = 0; slot < SLOTS; slot++) if (s.slots[slot] !== target[slot]) moving.push(slot)
    if (moving.length) {
      s.migration = { from: s.slots.slice(), to: target, start: ctx.time, moving, done: 0 }
      ctx.log('app', `[admin] redis-cli --cluster ${n === 5 ? 'add-node 10.0.4.15:6379, then rebalance' : 'rebalance --cluster-weight node5=0'}: moving ${moving.length} slots`, 'info')
    }
  }
  s.lastN = n
  const mig = s.migration
  if (!mig) return
  const goal = Math.min(mig.moving.length, Math.floor(((ctx.time - mig.start) / MIGRATE) * mig.moving.length))
  const movingSet = new Set(mig.moving.slice(mig.done, goal))
  if (movingSet.size) {
    for (const slot of movingSet) s.slots[slot] = mig.to[slot]
    for (let key = 0; key < KEYS; key++) {
      const slot = KEY_SLOT[key]
      if (!movingSet.has(slot)) continue
      const a = mig.from[slot]
      const b = mig.to[slot]
      if (s.shards[a].data.delete(key)) insert(s, b, key, ctx.params, ctx)
    }
    mig.done = goal
  }
  if (mig.done >= mig.moving.length) {
    s.migration = null
    redisLog(ctx, SHARDS[n === 5 ? 4 : 0], 'M', `Cluster state changed: ok (${mig.moving.length} slots migrated with their keys)`, 'ok')
  }
}

function read(s: S, ctx: SimContext, show: boolean) {
  const params = ctx.params
  const emit = (trip: Parameters<SimContext['emit']>[0]) => {
    if (show) ctx.emit(trip)
  }
  const placement = placementOf(params)
  const key = pickKey(ctx.rand())
  const dbDown = ctx.failed.has('db')
  const owner = ownerOf(s, key, params)
  const via = placement === 'proxy' ? ['proxy'] : []
  const toDb = (delay: number, fill: number | undefined, part?: string) => {
    if (dbDown) {
      s.dbFailed++
      emit({ hops: ['app', 'db'], color: COLORS.miss, delay, dropAt: 1, dropTag: '503' })
      return
    }
    s.m.db.mark(ctx.time)
    emit({ hops: ['app', 'db'], color: COLORS.miss, back: true, backColor: COLORS.miss, delay })
    if (fill === undefined || !part) return
    insert(s, fill, key, params, ctx)
    const back = delay + travelTime(ctx.scene, ['app', 'db', 'app'])
    emit({ hops: ['app', ...via, part], color: COLORS.sync, delay: back })
    if (p(params, 'replicas', false) && fill < 4 && ctx.rand() < 0.5) {
      const other = part === SHARDS[fill] ? REPLICAS[fill] : SHARDS[fill]
      if (!ctx.failed.has(other)) emit({ hops: [part, other], color: COLORS.sync, delay: back + travelTime(ctx.scene, ['app', ...via, part]) })
    }
  }

  if (owner === undefined) {
    s.recent.push(false)
    emit({ hops: ['client', 'app'], color: COLORS.request, back: true, backColor: COLORS.miss })
    toDb(travelTime(ctx.scene, ['client', 'app']), undefined)
    return
  }

  // Redis Cluster: the client's copy of the slot map may be out of date.
  let first = owner
  let redirect: 'MOVED' | 'ASK' | null = null
  if (placement === 'cluster') {
    const slot = KEY_SLOT[key]
    first = s.map[slot]
    if (first !== owner) {
      redirect = s.migration ? 'ASK' : 'MOVED'
      s.m.redirects.mark(ctx.time)
      if (redirect === 'MOVED') {
        s.map = s.slots.slice()
        if (show) ctx.log('app', `[ioredis] MOVED ${slot} ${IP[owner]}:6379: slot map reloaded (CLUSTER SLOTS)`, 'info')
      }
    }
  }

  const part = partOf(s, owner)
  const firstPart = partOf(s, first)
  const hops = redirect ? ['client', 'app', firstPart, 'app', part] : ['client', 'app', ...via, part]
  const { down } = health(s, owner, ctx)
  const lead = travelTime(ctx.scene, ['client', 'app'])

  if (down) {
    s.recent.push(false)
    s.m.errors.mark(ctx.time)
    emit({ hops, color: COLORS.request, dropAt: hops.length - 1, dropTag: placement === 'cluster' ? 'CLUSTERDOWN' : 'timeout' })
    toDb(lead + 0.4, undefined)
    return
  }
  meter(s, part).mark(ctx.time)
  if (redirect) meter(s, firstPart).mark(ctx.time)
  const data = s.shards[owner].data
  if (data.has(key)) {
    s.recent.push(true)
    data.delete(key)
    data.set(key, true)
    emit({ hops, color: COLORS.request, back: true, backColor: COLORS.hit, tag: redirect ?? undefined, tagTone: redirect ? 'warn' : undefined })
  } else {
    s.recent.push(false)
    emit({ hops: hops.slice(1), color: COLORS.request, back: true, backColor: COLORS.miss, tag: redirect ?? undefined, delay: lead })
    emit({ hops: ['client', 'app'], color: COLORS.request, back: true, backColor: COLORS.miss })
    toDb(lead + travelTime(ctx.scene, [...hops.slice(1), ...hops.slice(1).reverse().slice(1)]), owner, part)
  }
}

export const distributedCache: Scenario<S> = {
  init: (_scene, params) => fresh(params),

  tick(s, ctx, dt) {
    const params = ctx.params
    const placement = placementOf(params)
    if (placement !== s.lastPlacement) {
      // A new way of placing keys: the cluster's slot map is set up at once, the ring is rebuilt in the client.
      const n = nodeCount(params)
      s.slots = TABLES[n].slice()
      s.map = TABLES[n].slice()
      s.migration = null
      s.lastN = n
      s.lastPlacement = placement
      ctx.log('app', `[cache] key placement: ${placement === 'modulo' ? 'hash % N' : placement === 'cluster' ? 'Redis Cluster hash slots' : placement === 'proxy' ? 'Envoy Redis proxy, ring hash' : 'ketama ring in the client'}`, 'info')
    }
    if (p(params, 'memory', 8) !== s.lastGb) {
      s.lastGb = p(params, 'memory', 8)
      for (let k = 0; k < SHARDS.length; k++) {
        const data = s.shards[k].data
        while (data.size > capacity(params)) {
          data.delete(data.keys().next().value!)
          s.m.evict.mark(ctx.time)
        }
      }
    }
    if (placement !== 'cluster') s.lastN = nodeCount(params)
    tickShards(s, ctx)
    tickCluster(s, ctx)
    every(s.acc, (p(params, 'rps', 40) / SCALE) * ctx.traffic, dt, () => {
      for (let i = 0; i < SUB; i++) read(s, ctx, i === 0)
      while (s.recent.length > HIT_WINDOW) s.recent.shift()
    })
  },

  stats(s, ctx): Stat[] {
    const params = ctx.params
    const placement = placementOf(params)
    const n = nodeCount(params)
    const hits = s.recent.filter(Boolean).length
    const rate = s.recent.length ? hits / s.recent.length : 0
    const db = s.m.db.rate(ctx.time) * UNIT
    const load = db / DB_LIMIT
    const k = (x: number) => `${num(x)}k`
    const gb = (keys: number) => num(keys / KEYS_PER_GB)
    const out: Stat[] = [
      { node: 'app', label: 'Cache hit rate', value: s.recent.length ? pct(rate) : '–', num: s.recent.length ? rate * 100 : undefined, tone: rate > 0.75 ? 'good' : rate < 0.5 ? 'bad' : 'neutral' },
      { node: 'app', label: 'Keys moved by node 5', value: pct(MOVED[placement]), num: MOVED[placement] * 100, tone: MOVED[placement] > 0.5 ? 'bad' : 'good' },
      { node: 'app', label: 'Cache errors / s', value: k(s.m.errors.rate(ctx.time) * UNIT), num: s.m.errors.rate(ctx.time) * UNIT, tone: s.m.errors.rate(ctx.time) > 0 ? 'bad' : 'neutral' },
      { node: 'app', label: 'Evictions / s', value: k(s.m.evict.rate(ctx.time) * UNIT), num: s.m.evict.rate(ctx.time) * UNIT },
      { node: 'db', label: 'Database reads / s', value: k(db), num: db, tone: load > 0.8 ? 'bad' : 'neutral' },
      { node: 'db', label: 'Database load', value: pct(load), num: load * 100, tone: load > 0.8 ? 'bad' : load < 0.5 ? 'good' : 'neutral' },
    ]
    if (placement === 'cluster') {
      const r = s.m.redirects.rate(ctx.time) * UNIT
      out.push({ node: 'app', label: 'Redirects / s', value: k(r), num: r, tone: r > 0 ? 'bad' : 'neutral' })
    }
    const cap = capacity(params)
    for (let i = 0; i < n; i++) {
      const sh = s.shards[i]
      const ids = p(params, 'replicas', false) && i < 4 ? [SHARDS[i], REPLICAS[i]] : [SHARDS[i]]
      for (const id of ids) {
        if (ctx.failed.has(id)) continue
        const r = (s.reads.get(id)?.rate(ctx.time, RATE_WINDOW) ?? 0) * UNIT
        out.push({ node: id, label: 'Reads / s', value: k(r), num: r })
        out.push({ node: id, label: 'Memory', value: `${gb(sh.lost ? 0 : sh.data.size)} / ${gb(cap)} GB`, num: (sh.lost ? 0 : sh.data.size) / KEYS_PER_GB })
      }
    }
    if (s.dbFailed) out.push({ node: 'db', label: 'Failed reads', value: String(s.dbFailed), tone: 'bad' })
    return out
  },

  config(s, ctx): ConfigFile[] {
    const params = ctx.params
    const placement = placementOf(params)
    const n = nodeCount(params)
    const replicas = p(params, 'replicas', false)
    const gbs = p(params, 'memory', 8)
    const nodes = IP.slice(0, n).map((ip) => `'${ip}:6379'`)
    const app: string[] =
      placement === 'cluster'
        ? [
            "import Redis from 'ioredis'",
            '',
            '// Redis Cluster: the client asks any node for the slot map',
            '// (CLUSTER SLOTS), keeps it, and follows MOVED and ASK.',
            'export const cache = new Redis.Cluster(',
            `  [${nodes.slice(0, 2).join(', ')}],`,
            `  { scaleReads: 'master', redisOptions: { commandTimeout: 100 } },`,
            ')',
          ]
        : placement === 'proxy'
          ? [
              "import Redis from 'ioredis'",
              '',
              '// Every read goes to the local Envoy sidecar, which hashes',
              '// the key and picks the node. The app sees one Redis.',
              "export const cache = new Redis({ host: '127.0.0.1', port: 6400,",
              '  commandTimeout: 100 })',
            ]
          : [
              "import { HashRing } from './hashring.js'",
              '',
              `// ${placement === 'modulo' ? 'hash(key) % N: simple, but N changing moves most keys' : 'ketama-style ring: 100 points per node'}`,
              `export const cache = new HashRing([`,
              ...nodes.map((x) => `  ${x},`),
              `], {`,
              `  distribution: '${placement === 'modulo' ? 'modula' : 'ketama'}',`,
              '  timeoutMs: 100,',
              `  ejectAfterMs: ${EJECT * 1000},   // stop using a dead node`,
              '})',
            ]
    const files: ConfigFile[] = [{ node: 'app', path: '/srv/shop/cache.js', text: app.join('\n') }]
    if (placement === 'proxy') {
      files.push({
        node: 'proxy',
        path: '/etc/envoy/envoy.yaml',
        text: [
          'static_resources:',
          '  listeners:',
          '  - address: { socket_address: { address: 127.0.0.1, port_value: 6400 } }',
          '    filter_chains:',
          '    - filters:',
          '      - name: envoy.filters.network.redis_proxy',
          '        typed_config:',
          '          "@type": type.googleapis.com/envoy.extensions.filters.network.redis_proxy.v3.RedisProxy',
          '          stat_prefix: product_cache',
          '          settings: { op_timeout: 0.1s }',
          '          prefix_routes: { catch_all_route: { cluster: product_cache } }',
          '  clusters:',
          '  - name: product_cache',
          '    lb_policy: RING_HASH        # the key is hashed onto a ring',
          '    outlier_detection: { consecutive_5xx: 3 }',
          '    load_assignment:',
          '      cluster_name: product_cache',
          '      endpoints: [{ lb_endpoints: [',
          ...IP.slice(0, n).map((ip) => `        { endpoint: { address: { socket_address: { address: ${ip}, port_value: 6379 } } } },`),
          '      ] }]',
        ].join('\n'),
      })
    }
    for (let i = 0; i < n; i++) {
      const lines = [
        `# ${SHARDS[i] === 'c5' ? 'cache-5' : `cache-${i + 1}`}: ${IP[i]}`,
        'port 6379',
        `maxmemory ${gbs}gb`,
        'maxmemory-policy allkeys-lru   # full: drop the least recently used key',
        'save ""                        # a cache: no snapshots to disk',
        'appendonly no',
        ...(placement === 'cluster'
          ? ['cluster-enabled yes', 'cluster-node-timeout 3000', 'cluster-require-full-coverage no   # other slots keep working']
          : ['cluster-enabled no']),
      ]
      files.push({ node: SHARDS[i], path: '/etc/redis/redis.conf', text: lines.join('\n') })
      if (replicas && i < 4)
        files.push({ node: REPLICAS[i], path: '/etc/redis/redis.conf', text: [`# replica of cache-${i + 1}: ${RIP[i]}`, `maxmemory ${gbs}gb`, 'maxmemory-policy allkeys-lru', ...(placement === 'cluster' ? ['cluster-enabled yes', 'cluster-node-timeout 3000'] : [`replicaof ${IP[i]} 6379`, '# Sentinel promotes this replica if the primary dies'])].join('\n') })
    }
    void s
    return files
  },

  onCommand(s, id, ctx) {
    const params = ctx.params
    const placement = placementOf(params)
    if (id === 'memory' || id === 'stats') {
      const sh = s.shards[1]
      const down = ctx.failed.has('c2') && sh.serving === 'c'
      if (down) {
        ctx.print(`Could not connect to Redis at ${IP[1]}:6379: Connection refused`, 'err')
        return
      }
      if (id === 'memory') {
        ctx.print('# Memory')
        ctx.print(`used_memory_human:${num(sh.data.size / KEYS_PER_GB, 2)}G`)
        ctx.print(`maxmemory:${p(params, 'memory', 8) * 1073741824}`)
        ctx.print(`maxmemory_human:${num(p(params, 'memory', 8), 2)}G`)
        ctx.print('maxmemory_policy:allkeys-lru', 'ok')
        return
      }
      const r = (s.reads.get(partOf(s, 1))?.rate(ctx.time) ?? 0) * UNIT * 1000
      ctx.print('# Stats')
      ctx.print(`instantaneous_ops_per_sec:${Math.round(r)}`)
      ctx.print(`keyspace_hits / keyspace_misses: hit rate ${s.recent.length ? pct(s.recent.filter(Boolean).length / s.recent.length) : '–'} across the cache`)
      ctx.print(`evicted_keys: about ${Math.round(s.m.evict.rate(ctx.time) * UNIT * 1000)} a second lately`, s.m.evict.rate(ctx.time) > 0 ? 'warn' : 'info')
      return
    }
    if (id === 'get') {
      const key = 41
      const owner = ownerOf(s, key, params)
      if (placement === 'cluster') {
        if (owner !== 0 && owner !== undefined) ctx.print(`-> Redirected to slot [${KEY_SLOT[key]}] located at ${IP[owner]}:6379`, 'warn')
        ctx.print(owner !== undefined && s.shards[owner].data.has(key) ? '"{\\"id\\":42,\\"name\\":\\"Blue mug\\",\\"price\\":10}"' : '(nil)', 'ok')
        return
      }
      if (owner === 0) ctx.print(s.shards[0].data.has(key) ? '"{\\"id\\":42,\\"name\\":\\"Blue mug\\",\\"price\\":10}"' : '(nil)', 'ok')
      else {
        ctx.print('(nil)', 'warn')
        ctx.print(`# cache-1 does not hold product:42: the app's ${placement === 'proxy' ? 'proxy' : 'client library'} hashes it to cache-${(owner ?? 0) + 1}. The node itself knows nothing of the others.`, 'info')
      }
      return
    }
    if (id === 'keyslot') {
      if (placement !== 'cluster') {
        ctx.print('(error) ERR This instance has cluster support disabled', 'err')
        ctx.print('# Set Key placement to Redis Cluster to use hash slots.', 'info')
        return
      }
      ctx.print(`(integer) ${KEY_SLOT[41]}`, 'ok')
      ctx.print(`# CRC16("product:42") % 16384. Slot ${KEY_SLOT[41]} belongs to cache-${s.slots[KEY_SLOT[41]] + 1}.`, 'info')
      return
    }
    if (id === 'check') {
      if (placement !== 'cluster') {
        ctx.print(`[ERR] Node ${IP[0]}:6379 is not configured as a cluster node.`, 'err')
        return
      }
      const n = nodeCount(params)
      for (let i = 0; i < n; i++) {
        let slots = 0
        for (let x = 0; x < SLOTS; x++) if (s.slots[x] === i) slots++
        const replica = p(params, 'replicas', false) && i < 4 ? 1 : 0
        ctx.print(`${s.shards[i].serving === 'r' ? RIP[i] : IP[i]}:6379 -> ${s.shards[i].data.size * 1000} keys | ${slots} slots | ${replica} slaves.`)
      }
      ctx.print(s.migration ? `[WARNING] ${s.migration.moving.length - s.migration.done} slots still migrating.` : '[OK] All 16384 slots covered.', s.migration ? 'warn' : 'ok')
      return
    }
    ctx.print(`command not handled: ${id}`, 'err')
  },
}
