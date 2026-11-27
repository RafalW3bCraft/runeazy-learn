import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p, pct, travelTime } from '../types'

/**
 * Design a nearby-places service: "places within r km of me", for a city of 50 km by 50 km around London.
 *
 * The places are not stored one by one. Their density is a fixed mixture: a busy centre, four town centres and
 * a thin spread everywhere, scaled to "Places in the city". Counting the places in any rectangle is exact
 * (normal distribution functions), so every number below is computed, not made up:
 *   - Lat and lng indexes: PostgreSQL ANDs a bitmap scan of the latitude band with one of the longitude band.
 *     Rows read = places in the band 2r tall across the whole city, plus those in the band 2r wide.
 *   - Geohash: the real geohash of the searcher's point (base 32, interleaved bits) and, with neighbours, the 8
 *     cells around it, computed by encoding points one cell away. Places scanned = places in those cells. The
 *     search circle is sampled at 48 points of equal area; those outside the searched cells are missed results.
 *     Each cell's list is cached in Redis under geo:<precision>:<geohash> (LRU, 2,000 keys). A miss reads the
 *     cell from the read replica. A business update deletes the cached key of its cell.
 *   - Quadtree: built over the city from the same counts. A cell splits into four while it holds more than 100
 *     places. A search visits the leaves that touch the circle's bounding box: nothing is missed. Each location
 *     service builds its own tree in memory: at start-up (it takes seconds, and the load balancer skips it till
 *     then) and again every REBUILD seconds from the replica to pick up updates.
 * The replica has 4 cores of query time; past full use, queries queue and then time out. Query latency is the
 * time inside the service in real milliseconds; the stage itself is not slowed down.
 */

// ── The city ────────────────────────────────────────────────────────────────────────────────────────────────
const H = 25 // half the side of the city, km
const [LAT0, LNG0] = [51.5074, -0.1278]
const KY = 110.574 // km per degree of latitude
const KX = 111.32 * Math.cos((LAT0 * Math.PI) / 180) // km per degree of longitude here
/** Where places are: [x km, y km, sigma km, share]. The rest of the share is spread evenly. */
const BLOBS: [number, number, number, number][] = [
  [0, 0, 4, 0.4],
  [-12, 8, 2.5, 0.1],
  [13, -6, 3, 0.1],
  [7, 13, 2, 0.07],
  [-9, -12, 2.5, 0.08],
]
const EVEN = 1 - BLOBS.reduce((a, b) => a + b[3], 0)

function erf(x: number) {
  // Abramowitz and Stegun 7.1.26
  const s = Math.sign(x)
  const t = 1 / (1 + 0.3275911 * Math.abs(x))
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return s * y
}
const cdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2))
const span = (a: number, b: number, c: number, sd: number) => cdf((b - c) / sd) - cdf((a - c) / sd)
/** Share of each blob that falls inside the city, so the whole city holds exactly P places. */
const INSIDE = BLOBS.map(([cx, cy, sd]) => span(-H, H, cx, sd) * span(-H, H, cy, sd))

/** Places in a rectangle of the city (km). */
function count(P: number, x0: number, y0: number, x1: number, y1: number) {
  ;[x0, y0, x1, y1] = [Math.max(x0, -H), Math.max(y0, -H), Math.min(x1, H), Math.min(y1, H)]
  if (x1 <= x0 || y1 <= y0) return 0
  let n = (EVEN * (x1 - x0) * (y1 - y0)) / (4 * H * H)
  BLOBS.forEach(([cx, cy, sd, w], i) => (n += (w * span(x0, x1, cx, sd) * span(y0, y1, cy, sd)) / INSIDE[i]))
  return P * n
}
/** Places per km² at a point. */
function density(P: number, x: number, y: number) {
  if (Math.abs(x) > H || Math.abs(y) > H) return 0
  let d = EVEN / (4 * H * H)
  BLOBS.forEach(([cx, cy, sd, w], i) => (d += (w * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sd * sd))) / (2 * Math.PI * sd * sd) / INSIDE[i]))
  return P * d
}
/** Where a searcher is: people search where places are. */
function searcher(ctx: SimContext): [number, number] {
  for (let tries = 0; tries < 10; tries++) {
    let pick = ctx.rand()
    let pt: [number, number] | null = null
    for (const [cx, cy, sd, w] of BLOBS) {
      if ((pick -= w) < 0) {
        const [u, v] = [Math.max(1e-9, ctx.rand()), ctx.rand()]
        const m = Math.sqrt(-2 * Math.log(u)) * sd
        pt = [cx + m * Math.cos(2 * Math.PI * v), cy + m * Math.sin(2 * Math.PI * v)]
        break
      }
    }
    pt ??= [(ctx.rand() * 2 - 1) * H, (ctx.rand() * 2 - 1) * H]
    if (Math.abs(pt[0]) < H - 0.5 && Math.abs(pt[1]) < H - 0.5) return pt
  }
  return [0, 0]
}
const toLat = (y: number) => LAT0 + y / KY
const toLng = (x: number) => LNG0 + x / KX

// ── Geohash ─────────────────────────────────────────────────────────────────────────────────────────────────
const B32 = '0123456789bcdefghjkmnpqrstuvwxyz'
/** Encode a point: bits alternate longitude, latitude, halving the range each time; every 5 bits is a character. */
export function geohash(lat: number, lng: number, precision: number) {
  let [la0, la1, lo0, lo1] = [-90, 90, -180, 180]
  let [hash, bits, ch, even] = ['', 0, 0, true]
  while (hash.length < precision) {
    if (even) {
      const mid = (lo0 + lo1) / 2
      ch = ch * 2 + (lng >= mid ? 1 : 0)
      if (lng >= mid) lo0 = mid
      else lo1 = mid
    } else {
      const mid = (la0 + la1) / 2
      ch = ch * 2 + (lat >= mid ? 1 : 0)
      if (lat >= mid) la0 = mid
      else la1 = mid
    }
    even = !even
    if (++bits === 5) [hash, bits, ch] = [hash + B32[ch], 0, 0]
  }
  return hash
}
/** A geohash cell as a rectangle in km. */
function cellBox(hash: string): [number, number, number, number] {
  let [la0, la1, lo0, lo1] = [-90, 90, -180, 180]
  let even = true
  for (const c of hash) {
    const v = B32.indexOf(c)
    for (let b = 4; b >= 0; b--) {
      const on = (v >> b) & 1
      if (even) [lo0, lo1] = on ? [(lo0 + lo1) / 2, lo1] : [lo0, (lo0 + lo1) / 2]
      else [la0, la1] = on ? [(la0 + la1) / 2, la1] : [la0, (la0 + la1) / 2]
      even = !even
    }
  }
  return [(lo0 - LNG0) * KX, (la0 - LAT0) * KY, (lo1 - LNG0) * KX, (la1 - LAT0) * KY]
}
/** Cell size in km at this latitude: [width, height]. */
const cellSize = (precision: number) => {
  const bits = 5 * precision
  return [(360 / 2 ** Math.ceil(bits / 2)) * KX, (180 / 2 ** Math.floor(bits / 2)) * KY]
}
/** The cell of a point and, with neighbours, the 8 around it: N, NE, E, SE, S, SW, W, NW. */
function cellsFor(x: number, y: number, precision: number, neighbours: boolean) {
  const own = geohash(toLat(y), toLng(x), precision)
  if (!neighbours) return [own]
  const [x0, y0, x1, y1] = cellBox(own)
  const [cx, cy, w, h] = [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0]
  const around = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]]
  return [own, ...around.map(([dx, dy]) => geohash(toLat(cy + dy * h), toLng(cx + dx * w), precision))]
}

// ── Quadtree ────────────────────────────────────────────────────────────────────────────────────────────────
const LEAF = 100 // most places a leaf may hold before it splits
interface QNode { x: number; y: number; size: number; n: number; kids?: QNode[] }
function buildTree(P: number, x: number, y: number, size: number, depth = 0): QNode {
  const n = count(P, x, y, x + size, y + size)
  const node: QNode = { x, y, size, n }
  if (n > LEAF && depth < 16) {
    const h = size / 2
    node.kids = [buildTree(P, x, y, h, depth + 1), buildTree(P, x + h, y, h, depth + 1), buildTree(P, x, y + h, h, depth + 1), buildTree(P, x + h, y + h, h, depth + 1)]
  }
  return node
}
const leavesOf = (t: QNode): number => (t.kids ? t.kids.reduce((a, k) => a + leavesOf(k), 0) : 1)
/** The leaves that touch a box. */
function touching(t: QNode, x0: number, y0: number, x1: number, y1: number, out: QNode[]) {
  if (t.x > x1 || t.x + t.size < x0 || t.y > y1 || t.y + t.size < y0) return out
  if (!t.kids) out.push(t)
  else for (const k of t.kids) touching(k, x0, y0, x1, y1, out)
  return out
}

// ── The search circle, sampled at 48 points of equal area ───────────────────────────────────────────────────
const RINGS = 4
const SPOKES = 12
const DISC = Array.from({ length: RINGS * SPOKES }, (_, i) => {
  const [ring, spoke] = [Math.floor(i / SPOKES), i % SPOKES]
  const r = Math.sqrt((ring + 0.5) / RINGS)
  const a = ((spoke + (ring % 2) * 0.5) / SPOKES) * 2 * Math.PI
  return [r * Math.cos(a), r * Math.sin(a)]
})

// ── Costs (real milliseconds) ───────────────────────────────────────────────────────────────────────────────
const APP_MS = 1 // parse, rank the top 20, serialise
const FILTER_MS = 0.0004 // distance check of one place in memory
const REDIS_MS = 0.6 // one MGET for all the cells
const SQL_MS = 1.5 // one round trip to PostgreSQL
const INDEX_ROW_MS = 0.004 // one index entry read in a bitmap index scan
const HEAP_ROW_MS = 0.01 // one row fetched from the table
const DB_CORES = 4 // replica: ms of query time it can give each ms
const CACHE_KEYS = 2000
const REBUILD = 30 // seconds between quadtree rebuilds
const WRITE_EVERY = 2 // a business adds or edits a place every 2 s
const [FAST, NEAR] = [2.2, 3]
const SERVICES = ['lbs1', 'lbs2']
const IP: Record<string, string> = { lbs1: '10.0.3.11', lbs2: '10.0.3.12' }

interface Service { builtAt: number; readyAt: number; behind: number; was: boolean; building: boolean }
interface Query { t: number; lbs: string; ms: number; scanned: number; cells: number; found: number; missed: number }
interface S {
  acc: { t: number }; wacc: { t: number }; mode: string; precision: number; P: number; tree: QNode; leaves: number
  lbs: Record<string, Service>; rr: number
  cache: Map<string, number>; cacheWasDown: boolean; lookups: { t: number; hit: boolean }[]
  queries: Query[]; dbWork: { t: number; ms: number }[]; rows: { t: number; n: number }[]
  m: Record<'searches' | 'errors' | 'dbq' | 'writes' | 'updates' | 'refused', RateMeter>; cleared: number; lastLog: number; lastSlow: number
}

const modeOf = (ctx: SimContext) => p(ctx.params, 'index', 'geohash9')
const placesOf = (ctx: SimContext) => Math.round(p(ctx.params, 'places', 200)) * 1000
const down = (ctx: SimContext, id: string) => ctx.failed.has(id)
const fmt = (n: number) => Math.round(n).toLocaleString('en-GB')
/** Replica load over the last 2 s, as a share of its cores. */
const dbLoad = (s: S, now: number) => s.dbWork.filter((w) => now - w.t <= 2).reduce((a, w) => a + w.ms, 0) / 2 / (1000 * DB_CORES)

/** What one search costs and finds, given where it is and the state of every part. */
function search(s: S, ctx: SimContext, x: number, y: number, record: boolean) {
  const r = p(ctx.params, 'radius', 0.5)
  const mode = modeOf(ctx)
  const P = s.P
  const out = { ok: true, why: '', ms: APP_MS, scanned: 0, cells: 0, found: 0, missed: 0, total: 0, cacheHits: 0, cacheMiss: 0, db: false, rows: 0, keys: [] as string[] }
  const samples = DISC.map(([dx, dy]) => [x + dx * r, y + dy * r])
  const each = samples.map(([sx, sy]) => (density(P, sx, sy) * Math.PI * r * r) / DISC.length)
  out.total = each.reduce((a, b) => a + b, 0)
  const load = dbLoad(s, ctx.time)
  const queue = 1 / (1 - Math.min(load, 0.9))
  const dbCall = (ms: number) => {
    if (down(ctx, 'replica')) return void Object.assign(out, { ok: false, why: 'replica' })
    if (load > 1 && ctx.rand() < 1 - 1 / load) return void Object.assign(out, { ok: false, why: 'timeout' })
    out.db = true
    out.ms += ms * queue
    if (record) s.dbWork.push({ t: ctx.time, ms })
  }
  if (mode === 'latlng') {
    // BitmapAnd of the latitude band and the longitude band, then a heap fetch of the box they share.
    const band = count(P, -H, y - r, H, y + r) + count(P, x - r, -H, x + r, H)
    const box = count(P, x - r, y - r, x + r, y + r)
    out.rows = band
    out.scanned = band
    out.cells = 0
    dbCall(SQL_MS + band * INDEX_ROW_MS + box * HEAP_ROW_MS)
    out.found = out.total
  } else if (mode === 'quadtree') {
    const leaves = touching(s.tree, x - r, y - r, x + r, y + r, [])
    out.cells = leaves.length
    out.scanned = leaves.reduce((a, l) => a + l.n, 0)
    out.ms += 0.002 * leaves.length + out.scanned * FILTER_MS
    out.found = out.total
  } else {
    const precision = s.precision
    const cells = cellsFor(x, y, precision, mode === 'geohash9')
    const boxes = cells.map(cellBox)
    out.keys = cells.map((c) => `geo:${precision}:${c}`)
    out.cells = cells.length
    out.scanned = boxes.reduce((a, b) => a + count(P, ...b), 0)
    out.found = samples.reduce((a, [sx, sy], i) => a + (boxes.some(([x0, y0, x1, y1]) => sx >= x0 && sx < x1 && sy >= y0 && sy < y1) ? each[i] : 0), 0)
    out.missed = out.total - out.found
    out.ms += out.scanned * FILTER_MS
    let missRows = 0
    const cacheUp = !down(ctx, 'cache')
    if (cacheUp) out.ms += REDIS_MS
    out.keys.forEach((k, i) => {
      if (cacheUp && s.cache.has(k)) {
        out.cacheHits++
        if (record) s.cache.delete(k), s.cache.set(k, ctx.time)
      } else {
        out.cacheMiss++
        missRows += count(P, ...boxes[i])
      }
    })
    if (out.cacheMiss) {
      out.rows = missRows
      dbCall(SQL_MS + missRows * HEAP_ROW_MS)
      if (out.ok && cacheUp && record) {
        for (const k of out.keys) s.cache.set(k, ctx.time)
        while (s.cache.size > CACHE_KEYS) s.cache.delete(s.cache.keys().next().value!)
      }
    }
    if (record && cacheUp) for (let i = 0; i < out.keys.length; i++) s.lookups.push({ t: ctx.time, hit: i < out.cacheHits })
  }
  return out
}

/** The load balancer's pick: round robin over the services that are up and have an index to answer from. */
function pick(s: S, ctx: SimContext) {
  const ready = SERVICES.filter((id) => !down(ctx, id) && ctx.time >= s.lbs[id].readyAt)
  if (!ready.length) return null
  return ready[s.rr++ % ready.length]
}

/** One search, from a phone or the learner's terminal, with its packets. */
function run(s: S, ctx: SimContext, x: number, y: number, curl = false) {
  s.m.searches.mark(ctx.time)
  const lbs = pick(s, ctx)
  const inbound = ['phones', 'lb', ...(lbs ? [lbs] : [])]
  const tag = curl ? `GET /v1/search/nearby r=${p(ctx.params, 'radius', 0.5) * 1000}m` : undefined
  if (!lbs) {
    s.m.errors.mark(ctx.time)
    ctx.emit({ hops: ['phones', 'lb'], color: COLORS.request, speed: NEAR, tag, meta: { kind: 'q' } })
    ctx.emit({ hops: ['lb', 'phones'], color: COLORS.error, speed: NEAR, reply: true, delay: travelTime(ctx.scene, ['phones', 'lb'], NEAR), backTag: '502', tag: curl ? '502 Bad Gateway' : undefined })
    ctx.log('lb', `[error] no live upstreams while connecting to upstream "nearby", request: "GET /v1/search/nearby HTTP/1.1"`, 'err')
    if (curl) ctx.print('HTTP/1.1 502 Bad Gateway\n# both location services are down or still building their index', 'err')
    return
  }
  const res = search(s, ctx, x, y, true)
  let t = travelTime(ctx.scene, inbound, NEAR)
  ctx.emit({ hops: inbound, color: COLORS.request, speed: NEAR, tag, meta: { kind: 'q' } })
  const mode = modeOf(ctx)
  if (mode !== 'latlng' && mode !== 'quadtree' && !down(ctx, 'cache')) {
    const allHit = res.cacheMiss === 0
    ctx.emit({ hops: [lbs, 'cache'], color: COLORS.request, back: true, backColor: allHit ? COLORS.hit : COLORS.miss, speed: FAST, delay: t, meta: { kind: 'mget' } })
    t += 2 * travelTime(ctx.scene, [lbs, 'cache'], FAST)
  }
  if (res.db || res.why === 'replica' || res.why === 'timeout') {
    const failed = !res.ok
    ctx.emit({ hops: [lbs, 'replica'], color: COLORS.miss, back: !failed, backColor: COLORS.miss, dropAt: failed && res.why === 'replica' ? 1 : undefined, speed: FAST, delay: t, meta: { kind: 'sql' } })
    if (res.ok) s.m.dbq.mark(ctx.time), s.rows.push({ t: ctx.time, n: res.rows })
    t += 2 * travelTime(ctx.scene, [lbs, 'replica'], FAST)
    if (res.ok && res.db && mode !== 'latlng' && !down(ctx, 'cache'))
      ctx.emit({ hops: [lbs, 'cache'], color: COLORS.sync, speed: FAST, delay: t, meta: { kind: 'fill' } })
  }
  const ok = res.ok
  if (!ok) s.m.errors.mark(ctx.time)
  else {
    s.queries.push({ t: ctx.time, lbs, ms: res.ms, scanned: res.scanned, cells: res.cells, found: res.found, missed: res.missed })
    if (s.queries.length > 200) s.queries.shift()
  }
  const back = [...inbound].reverse()
  const status = ok ? '200 OK' : res.why === 'timeout' ? '504 Gateway Timeout' : '503 Service Unavailable'
  ctx.emit({ hops: back, color: ok ? (res.missed > 0.05 * res.total && res.missed >= 1 ? COLORS.miss : COLORS.hit) : COLORS.error, speed: NEAR, reply: true, delay: t, tag: curl ? `${status} · ${Math.round(res.found)} places` : undefined, tagTone: ok ? 'ok' : 'err' })
  const lat = toLat(y).toFixed(4)
  const lng = toLng(x).toFixed(4)
  if (!ok && res.why === 'replica') ctx.log(lbs, `level=error msg="search failed" err="dial tcp 10.0.4.21:5432: connect: connection refused" lat=${lat} lng=${lng}`, 'err')
  if (!ok && res.why === 'timeout') ctx.log(lbs, `level=error msg="search failed" err="canceling statement due to statement timeout" lat=${lat} lng=${lng}`, 'err')
  if (ok && (curl || ctx.time - s.lastLog > 2.5)) {
    s.lastLog = ctx.time
    ctx.log(lbs, `level=info msg=search lat=${lat} lng=${lng} radius_m=${p(ctx.params, 'radius', 0.5) * 1000} index=${mode} cells=${res.cells} scanned=${Math.round(res.scanned)} results=${Math.round(res.found)} missed=${Math.round(res.missed)} took_ms=${res.ms.toFixed(1)}`, res.missed >= 1 ? 'warn' : 'info')
  }
  if (ok && mode === 'latlng' && res.ms > 100 && ctx.time - s.lastSlow > 3) {
    s.lastSlow = ctx.time
    ctx.log('replica', `LOG:  duration: ${res.ms.toFixed(3)} ms  statement: SELECT id, name, lat, lng FROM places WHERE lat BETWEEN ${(+lat - p(ctx.params, 'radius', 0.5) / KY).toFixed(4)} AND ${(+lat + p(ctx.params, 'radius', 0.5) / KY).toFixed(4)} AND lng BETWEEN ...`, 'warn')
  }
  if (curl) {
    if (!ok) ctx.print(`HTTP/1.1 ${status}\n{"error":"${res.why === 'replica' ? 'places database unreachable' : 'query timed out'}"}`, 'err')
    else {
      ctx.print('HTTP/1.1 200 OK', 'ok')
      ctx.print(`{\n  "center": {"lat": ${lat}, "lng": ${lng}}, "radius_m": ${p(ctx.params, 'radius', 0.5) * 1000},\n  "served_by": "${lbs} (${IP[lbs]})", "index": "${mode === 'latlng' ? 'postgres lat/lng b-trees' : mode === 'quadtree' ? 'in-memory quadtree' : `geohash p${s.precision}`}",\n  "cells_searched": ${res.cells}, "places_scanned": ${Math.round(res.scanned)},\n  "results_in_radius": ${Math.round(res.found)}, "returned": ${Math.min(20, Math.round(res.found))},\n  "took_ms": ${res.ms.toFixed(1)}\n}`)
      if (res.missed >= 1) ctx.print(`# ${Math.round(res.missed)} places inside the radius were in cells nobody searched`, 'warn')
    }
  }
}

/** A business adds or edits a place: written to the primary, copied to the replica, and its cached cell dropped. */
function write(s: S, ctx: SimContext) {
  const [x, y] = searcher(ctx)
  const id = 48000 + Math.floor(ctx.rand() * 9000)
  s.m.updates.mark(ctx.time)
  ctx.emit({ hops: ['owners', 'biz'], color: COLORS.write, speed: NEAR, meta: { kind: 'w' } })
  const t = travelTime(ctx.scene, ['owners', 'biz'], NEAR)
  if (down(ctx, 'primary')) {
    s.m.refused.mark(ctx.time)
    ctx.emit({ hops: ['biz', 'primary'], color: COLORS.write, dropAt: 1, speed: FAST, delay: t, meta: { kind: 'w' } })
    ctx.log('biz', `PUT /v1/places/${id} 503 - could not connect to places-primary:5432`, 'err')
    return
  }
  s.m.writes.mark(ctx.time + t)
  ctx.emit({ hops: ['biz', 'primary'], color: COLORS.write, back: true, backColor: COLORS.hit, speed: FAST, delay: t, meta: { kind: 'w' } })
  const t2 = t + travelTime(ctx.scene, ['biz', 'primary'], FAST)
  if (!down(ctx, 'replica')) ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, speed: FAST, delay: t2, meta: { kind: 'wal' } })
  const key = `geo:${s.precision}:${geohash(toLat(y), toLng(x), s.precision)}`
  if (modeOf(ctx).startsWith('geohash') && !down(ctx, 'cache')) {
    ctx.emit({ hops: ['biz', 'cache'], color: COLORS.sync, speed: FAST, delay: t2, meta: { kind: 'del' } })
    if (s.cache.delete(key)) s.cleared++
  }
  if (modeOf(ctx) === 'quadtree') for (const id of SERVICES) s.lbs[id].behind++
  if (ctx.rand() < 0.4) ctx.log('biz', `PUT /v1/places/${id} 200 lat=${toLat(y).toFixed(5)} lng=${toLng(x).toFixed(5)} geohash=${key.split(':')[2]}${modeOf(ctx).startsWith('geohash') ? ` DEL ${key}` : ''}`)
}

const lbsConf = (s: S, ctx: SimContext) => {
  const mode = modeOf(ctx)
  return `# /etc/nearby/lbs.yaml  (location-based service)
listen: :8080
search:
  max_radius_m: 10000
  default_radius_m: ${p(ctx.params, 'radius', 0.5) * 1000}
  max_results: 20
index:
  type: ${mode === 'latlng' ? 'sql_latlng   # range query on two b-tree indexes' : mode === 'quadtree' ? 'quadtree' : 'geohash'}
${mode.startsWith('geohash') ? `  geohash:
    precision: ${s.precision}          # cell ${cellSize(s.precision).map((v) => (v >= 1 ? `${v.toFixed(2)} km` : `${Math.round(v * 1000)} m`)).join(' x ')} here
    search_neighbours: ${mode === 'geohash9'}   # own cell${mode === 'geohash9' ? ' + 8 around it' : ' only'}
cache:
  addr: 10.0.3.30:6379
  key: "geo:{precision}:{geohash}"
` : ''}${mode === 'quadtree' ? `  quadtree:
    max_places_per_leaf: ${LEAF}
    build_from: replica          # SELECT id, lat, lng FROM places
    rebuild_every: ${REBUILD}s
` : ''}database:
  replica: postgres://lbs@10.0.4.21:5432/places
  statement_timeout: 2s
`
}

export const proximity: Scenario<S> = {
  init: (_scene, params) => {
    const P = Math.round(Number(params.places ?? 200)) * 1000
    const tree = buildTree(P, -H, -H, 2 * H)
    return {
      acc: { t: 0 }, wacc: { t: 0 }, mode: String(params.index ?? 'geohash9'), precision: Number(params.precision ?? 6), P, tree, leaves: leavesOf(tree),
      lbs: Object.fromEntries(SERVICES.map((id) => [id, { builtAt: 0, readyAt: 0, behind: 0, was: false, building: false }])), rr: 0,
      cache: new Map(), cacheWasDown: false, lookups: [], queries: [], dbWork: [], rows: [],
      m: { searches: new RateMeter(), errors: new RateMeter(), dbq: new RateMeter(), writes: new RateMeter(), updates: new RateMeter(), refused: new RateMeter() },
      cleared: 0, lastLog: -9, lastSlow: -9,
    }
  },

  tick(s, ctx, dt) {
    const P = placesOf(ctx)
    if (P !== s.P) {
      s.P = P
      s.tree = buildTree(P, -H, -H, 2 * H)
      s.leaves = leavesOf(s.tree)
      s.cache.clear()
    }
    const precision = p(ctx.params, 'precision', 6)
    if (precision !== s.precision) s.precision = precision
    const mode = modeOf(ctx)
    if (mode !== s.mode) {
      s.mode = mode
      for (const id of SERVICES) Object.assign(s.lbs[id], { builtAt: ctx.time, behind: 0 })
    }
    // The cache restarts empty after it was down.
    if (down(ctx, 'cache')) {
      if (!s.cacheWasDown) ctx.log('cache', '# redis-server killed: every cached cell is gone', 'err')
      s.cacheWasDown = true
      s.cache.clear()
    } else if (s.cacheWasDown) {
      s.cacheWasDown = false
      ctx.log('cache', `1:M ${clock(ctx.time)}.000 * Ready to accept connections tcp (empty dataset, maxmemory-policy allkeys-lru)`, 'ok')
    }
    // Location services: a restarted one must build its quadtree before it serves; every one rebuilds now and then.
    for (const id of SERVICES) {
      const svc = s.lbs[id]
      if (down(ctx, id)) {
        if (!svc.was) ctx.log(id, 'level=error msg="process exited" signal=SIGKILL', 'err')
        svc.was = true
        continue
      }
      if (svc.was) {
        svc.was = false
        const build = mode === 'quadtree' ? 1.5 + (2.5 * s.P) / 200000 : 0
        svc.readyAt = ctx.time + build
        svc.builtAt = ctx.time + build
        svc.behind = 0
        svc.building = build > 0
        ctx.log(id, mode === 'quadtree' ? `level=info msg="loading places from replica to build quadtree" places=${s.P}` : 'level=info msg="listening" addr=:8080 index=' + mode, 'info')
      }
      if (svc.building) {
        // The tree is built from the replica: while it is down, the build waits and the service stays out.
        if (down(ctx, 'replica')) {
          svc.readyAt += dt
          svc.builtAt += dt
          if (Math.floor(ctx.time / 3) !== Math.floor((ctx.time - dt) / 3))
            ctx.log(id, 'level=error msg="cannot load places, retrying" err="dial tcp 10.0.4.21:5432: connect: connection refused"', 'err')
        } else if (ctx.time >= svc.readyAt) {
          svc.building = false
          ctx.log(id, `level=info msg="quadtree built, serving" places=${s.P} leaves=${s.leaves} max_per_leaf=${LEAF}`, 'ok')
        }
        if (mode !== 'quadtree') Object.assign(svc, { building: false, readyAt: ctx.time })
      }
      if (mode === 'quadtree' && ctx.time - svc.builtAt >= REBUILD && ctx.time >= svc.readyAt) {
        if (down(ctx, 'replica')) {
          if (Math.floor(ctx.time * 2) % 10 === 0 && Math.floor((ctx.time - dt) * 2) % 10 !== 0)
            ctx.log(id, 'level=error msg="quadtree rebuild failed, still serving the old tree" err="dial tcp 10.0.4.21:5432: connect: connection refused"', 'err')
        } else {
          svc.builtAt = ctx.time
          svc.behind = 0
          ctx.log(id, `level=info msg="quadtree rebuilt" places=${s.P} leaves=${s.leaves} swapped_in=true`, 'ok')
        }
      }
    }
    every(s.acc, p(ctx.params, 'rps', 6) * ctx.traffic, dt, () => {
      const [x, y] = searcher(ctx)
      run(s, ctx, x, y)
    })
    every(s.wacc, 1 / WRITE_EVERY, dt, () => write(s, ctx))
    s.dbWork = s.dbWork.filter((w) => ctx.time - w.t <= 3)
    s.rows = s.rows.filter((w) => ctx.time - w.t <= 3)
    s.lookups = s.lookups.filter((l) => ctx.time - l.t <= 6)
  },

  onCommand(s, id, ctx) {
    if (id === 'curl') {
      // Soho, central London.
      run(s, ctx, (-0.1365 - LNG0) * KX, (51.5136 - LAT0) * KY, true)
    }
    if (id === 'explain') {
      const mode = modeOf(ctx)
      const r = p(ctx.params, 'radius', 0.5)
      const [x, y] = [(-0.1365 - LNG0) * KX, (51.5136 - LAT0) * KY]
      const res = search(s, ctx, x, y, false)
      if (down(ctx, 'replica')) return void ctx.print('psql: error: connection to server at "10.0.4.21", port 5432 failed: Connection refused', 'err')
      if (mode === 'latlng') {
        const lat = count(s.P, -H, y - r, H, y + r)
        const lng = count(s.P, x - r, -H, x + r, H)
        const box = count(s.P, x - r, y - r, x + r, y + r)
        ctx.print(` Bitmap Heap Scan on places  (actual rows=${fmt(box)})
   Recheck Cond: lat BETWEEN ... AND lng BETWEEN ...
   ->  BitmapAnd
         ->  Bitmap Index Scan on places_lat_idx  (actual rows=${fmt(lat)})
         ->  Bitmap Index Scan on places_lng_idx  (actual rows=${fmt(lng)})
 Execution Time: ${res.ms.toFixed(3)} ms`)
        ctx.print(`# ${fmt(lat + lng)} index entries read to find ${fmt(box)} rows in the box: each index only narrows one direction`, 'warn')
      } else if (mode === 'quadtree') {
        ctx.print(`# index type quadtree: searches never reach PostgreSQL. Each service ran this at start-up:
 Seq Scan on places  (actual rows=${fmt(s.P)})
 Execution Time: ${(s.P * 0.0011).toFixed(3)} ms
# and built ${fmt(s.leaves)} leaves of at most ${LEAF} places in memory`)
      } else {
        const cells = cellsFor(x, y, s.precision, mode === 'geohash9')
        ctx.print(` Bitmap Heap Scan on places  (actual rows=${fmt(res.scanned)})
   ->  BitmapOr
${cells.map((c) => `         ->  Bitmap Index Scan on places_geohash_idx\n               Index Cond: geohash ~>=~ '${c}' AND geohash ~<~ '${c.slice(0, -1)}${String.fromCharCode(c.charCodeAt(c.length - 1) + 1)}'`).join('\n')}
 Execution Time: ${(SQL_MS + res.scanned * HEAP_ROW_MS).toFixed(3)} ms`)
        ctx.print(`# a geohash prefix is a range of the b-tree: ${cells.length} short range scans. The service caches each cell's rows in Redis.`, 'info')
      }
    }
    if (id === 'redis') {
      if (down(ctx, 'cache')) return void ctx.print('Could not connect to Redis at 10.0.3.30:6379: Connection refused', 'err')
      const hits = s.lookups.filter((l) => l.hit).length
      ctx.print(`# Keyspace\ndb0:keys=${s.cache.size},expires=0\n# Stats (last 6 s)\nkeyspace_hits:${hits}\nkeyspace_misses:${s.lookups.length - hits}\nevicted_keys:${Math.max(0, s.cache.size >= CACHE_KEYS ? 1 : 0)}`)
      const sample = [...s.cache.keys()].slice(-3)
      if (sample.length) ctx.print(`# newest keys: ${sample.join('  ')}`, 'info')
      else if (!modeOf(ctx).startsWith('geohash')) ctx.print('# the index type is not geohash: nothing is cached by cell', 'info')
    }
  },

  stats(s, ctx) {
    const now = ctx.time
    const recent = s.queries.filter((q) => now - q.t <= 4)
    const avg = (f: (q: Query) => number) => (recent.length ? recent.reduce((a, q) => a + f(q), 0) / recent.length : 0)
    const sum = (f: (q: Query) => number) => recent.reduce((a, q) => a + f(q), 0)
    const missed = sum((q) => q.found + q.missed) > 0 ? sum((q) => q.missed) / sum((q) => q.found + q.missed) : 0
    const rate = (k: keyof S['m']) => s.m[k].rate(now)
    const perSec = (node: string | undefined, label: string, n: number, bad = false): Stat => ({ node, label, value: num(n), num: n, tone: bad && n > 0 ? 'bad' : undefined })
    const mode = modeOf(ctx)
    const hits = s.lookups.filter((l) => l.hit).length
    const hitRate = s.lookups.length ? hits / s.lookups.length : 0
    const ms = avg((q) => q.ms)
    const rows = s.rows.filter((w) => now - w.t <= 3).reduce((a, w) => a + w.n, 0) / 3
    const load = dbLoad(s, now)
    return [
      perSec('phones', 'Searches / s', rate('searches')),
      { node: 'phones', label: 'Results found', value: recent.length ? fmt(avg((q) => q.found)) : '–', num: Math.round(avg((q) => q.found)) },
      { node: 'phones', label: 'Missed results', value: recent.length ? pct(missed) : '–', num: Math.round(missed * 100), tone: missed > 0.005 ? 'bad' : 'good' },
      perSec('phones', 'Errors / s', rate('errors'), true),
      { node: 'lb', label: 'Query latency', value: recent.length ? `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms` : '–', num: Math.round(ms * 10) / 10, tone: ms > 100 ? 'bad' : 'good' },
      ...SERVICES.flatMap((id): Stat[] => {
        const svc = s.lbs[id]
        const building = !down(ctx, id) && now < svc.readyAt
        const index = down(ctx, id) ? 'down' : mode === 'quadtree' ? (building ? `building ${Math.max(0, Math.round(100 * (1 - (svc.readyAt - now) / (1.5 + (2.5 * s.P) / 200000))))}%` : `${fmt(s.leaves)} leaves`) : mode === 'latlng' ? 'none: asks SQL' : 'geohash, in Redis'
        return [
          perSec(id, 'Requests / s', ctx.flow(id)),
          ...((): Stat[] => {
            // What this service's own recent searches cost.
            const mine = recent.filter((q) => q.lbs === id)
            const mean = (f: (q: Query) => number) => (mine.length ? mine.reduce((a, q) => a + f(q), 0) / mine.length : 0)
            const scanned = mean((q) => q.scanned)
            return [
              { node: id, label: 'Places scanned', value: mine.length ? fmt(scanned) : '–', num: Math.round(scanned), tone: scanned > 8 * Math.max(1, mean((q) => q.found)) ? 'bad' : undefined },
              { node: id, label: 'Cells searched', value: mine.length ? (mode === 'latlng' ? 'none' : num(mean((q) => q.cells))) : '–', num: Math.round(mean((q) => q.cells) * 10) / 10 },
            ]
          })(),
          { node: id, label: 'Index', value: index, tone: building || down(ctx, id) ? 'bad' : undefined },
          { node: id, label: 'Places not in index', value: mode === 'quadtree' ? String(svc.behind) : '–', num: mode === 'quadtree' ? svc.behind : 0, tone: svc.behind > 10 ? 'bad' : undefined },
        ]
      }),
      { node: 'cache', label: 'Cache hit rate', value: mode.startsWith('geohash') && s.lookups.length ? pct(hitRate) : '–', num: Math.round(hitRate * 100), tone: hitRate > 0.8 ? 'good' : undefined },
      { node: 'cache', label: 'Cells cached', value: String(s.cache.size), num: s.cache.size },
      perSec('replica', 'Queries / s', s.m.dbq.rate(now)),
      { node: 'replica', label: 'Rows read / s', value: fmt(rows), num: Math.round(rows) },
      { node: 'replica', label: 'CPU busy', value: pct(Math.min(1, load)), num: Math.round(Math.min(1, load) * 100), tone: load > 0.8 ? 'bad' : undefined },
      perSec('primary', 'Writes / s', rate('writes')),
      perSec('biz', 'Updates / s', rate('updates')),
      perSec('biz', 'Updates refused / s', rate('refused'), true),
      { node: 'biz', label: 'Cache keys cleared', value: String(s.cleared), num: s.cleared },
    ]
  },

  loads: (s) => ({ cache: Math.min(1, s.cache.size / CACHE_KEYS) }),

  config: (s, ctx) => [
    { node: 'lbs1', path: '/etc/nearby/lbs.yaml', text: lbsConf(s, ctx) },
    { node: 'lbs2', path: '/etc/nearby/lbs.yaml', text: lbsConf(s, ctx) },
    {
      node: 'lb',
      path: '/etc/nginx/conf.d/nearby.conf',
      text: `upstream nearby {\n    server 10.0.3.11:8080 max_fails=1 fail_timeout=5s;   # lbs1\n    server 10.0.3.12:8080 max_fails=1 fail_timeout=5s;   # lbs2\n}\nserver {\n    listen 443 ssl;\n    server_name api.example.com;\n    location /v1/search/ {\n        proxy_pass http://nearby;\n        proxy_next_upstream error timeout http_503;\n    }\n}\n`,
    },
    { node: 'cache', path: '/etc/redis/redis.conf', text: `bind 10.0.3.30\nport 6379\n# one key per geohash cell: geo:<precision>:<geohash> -> place ids and points\nmaxmemory 512mb\nmaxmemory-policy allkeys-lru\n# about ${CACHE_KEYS} cells fit; the least recently used cell goes first\nsave ""\n` },
    { node: 'replica', path: '/etc/postgresql/16/main/conf.d/replica.conf', text: `hot_standby = on\nprimary_conninfo = 'host=10.0.4.20 port=5432 user=replicator'\nstatement_timeout = 2s\nlog_min_duration_statement = 100ms\n# indexes on places:\n#   places_lat_idx      btree (lat)\n#   places_lng_idx      btree (lng)\n#   places_geohash_idx  btree (geohash text_pattern_ops)\n` },
  ],
}
