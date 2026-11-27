import type { Params } from '../../types'
import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, every, num, p } from '../types'

/**
 * Back-of-the-envelope estimation: a photo-sharing app, pics.example.com, before and after launch. Phones ask the
 * feed API (NGINX in front of up to four Node.js app servers) for photo records, which come from Redis or, on a
 * miss, from PostgreSQL; the photos themselves are downloaded from and uploaded to a Ceph object store (3 copies).
 *
 * The controls are the inputs of the capacity estimate. Daily active users, views per user and photo size are what
 * product expects, and the simulated users really behave that way. Two inputs are guesses the real system does not
 * follow: the peak factor (the busiest hour is really TRUE_PEAK times the day's average) and what one server can
 * take (a load test of the real feed request gives REAL_CAP a second; a hello-world benchmark gives far more).
 *
 * The estimate decides the fleet: ceil(estimated peak / (assumed capacity x HEADROOM)) app servers, at most four
 * (the rack). The stage then plays the real busiest hour, 20:00 to 21:00, in real time: one yellow dot is 1,000
 * photo views, one pink dot 50 uploads. Each app server and the database have a token bucket of their real
 * capacity: a dot that finds it empty is turned away with 503. Response time is modelled, not travelled: a server
 * at utilisation u takes SERVICE / (1 - u) ms (a single queue), plus 0.4 ms for a Redis hit or the database's own
 * time on a miss. The cache hits HIT of reads while the hot set (20% of a day's views x RECORD_KB) fits in
 * REDIS_GB, and fewer once it does not. Each estimate sits on the part it sizes, next to what that part measures.
 */
const APPS = ['app1', 'app2', 'app3', 'app4']
const IPS = ['10.0.1.11', '10.0.1.12', '10.0.1.13', '10.0.1.14']
const DAY = 86_400
const [TRUE_PEAK, UPLOADS, REAL_CAP, DB_CAP, HEADROOM] = [3, 0.2, 5000, 4000, 0.7]
const [VIEW_DOT, UP_DOT] = [1000, 50]
const [HIT, REDIS_GB, RECORD_KB, COPIES, SHARD_TB, YEARS] = [0.9, 64, 0.5, 3, 1, 5]
const [SERVICE, DB_SERVICE, BURST, FAST, DAYS_LIVE] = [4, 3, 2.5, 2, 120]

/** Requests (or bytes) in the last few seconds, each with its weight: one dot stands for many requests. */
class Meter {
  private events: { t: number; w: number }[] = []
  mark(t: number, w: number) {
    this.events.push({ t, w })
  }
  rate(now: number, window = 3) {
    this.events = this.events.filter((e) => now - e.t <= 10)
    return this.events.filter((e) => now - e.t <= window).reduce((a, e) => a + e.w, 0) / window
  }
}
interface Box { room: number; took: number; done: Meter; warned: number }
interface S {
  acc: { view: { t: number }; up: { t: number } }
  turn: number
  miss: number
  planned: number
  nextLog: number
  apps: Record<string, Box>
  db: Box
  lat: number[]
  /** How busy each app server is, for the models on the stage. */
  fill: Record<string, number>
  m: Record<'views' | 'ups' | 'errors' | 'queries' | 'out' | 'in', Meter>
}

/** The capacity estimate, worked out from the controls alone, the way it is done on paper. */
export function estimateOf(params: Params) {
  const dau = p(params, 'dau', 10) * 1e6
  const views = p(params, 'views', 30)
  const sizeKB = Number(p(params, 'size', '500'))
  const avgViews = (dau * views) / DAY
  const avgUps = (dau * UPLOADS) / DAY
  const peak = (avgViews + avgUps) * p(params, 'peak', 3)
  const perServer = Number(p(params, 'cap', '5000'))
  const needed = Math.max(1, Math.ceil(peak / (perServer * HEADROOM) - 1e-9))
  const dayBytes = dau * UPLOADS * sizeKB * 1e3 * COPIES
  const hotGB = (0.2 * dau * views * RECORD_KB) / 1e6
  const recordsTB = (dau * UPLOADS * 365 * YEARS * RECORD_KB) / 1e9
  return {
    dau, views, sizeKB, avgViews, avgUps, avg: avgViews + avgUps, peak, perServer, needed, running: Math.min(APPS.length, needed),
    dayBytes, yearBytes: dayBytes * 365, outPeak: avgViews * p(params, 'peak', 3) * sizeKB * 1e3, hotGB, recordsTB,
    shards: Math.max(1, Math.ceil(recordsTB / SHARD_TB)),
  }
}

const whole = (n: number) => Math.round(n).toLocaleString('en-GB')
/** Bytes in decimal units, as an estimate is written: 5.2 GB, 1.1 PB. */
function bytes(n: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']
  let i = 0
  while (n >= 1000 && i < units.length - 1) [n, i] = [n / 1000, i + 1]
  return `${n < 10 && i > 0 ? num(n, 1) : Math.round(n)} ${units[i]}`
}
/** Binary units, as Ceph and Redis print them. */
const tib = (n: number) => `${num(n / 2 ** 40, 1)} TiB`
const pib = (n: number) => `${num(n / 2 ** 50, 1)} PiB`
const at = (t: number) => {
  const s = Math.floor(t)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `20:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
}
const box = (): Box => ({ room: BURST * VIEW_DOT, took: 0, done: new Meter(), warned: -10 })
/** Take `w` requests from a token bucket that refills at `cap` a second. False: no room, turned away. */
function take(b: Box, w: number, cap: number, now: number) {
  b.room = Math.min(BURST * VIEW_DOT, b.room + (now - b.took) * cap)
  b.took = now
  if (b.room < w) return false
  b.room -= w
  b.done.mark(now, w)
  return true
}
const hitRate = (hotGB: number) => HIT * Math.min(1, REDIS_GB / hotGB) ** 0.7
const busy = (b: Box, cap: number, now: number) => Math.min(1, b.done.rate(now) / cap)

/** A request for the feed (a dot of views) or a new photo's record (a dot of uploads), through NGINX to a server. */
function route(s: S, ctx: SimContext, w: number, read: boolean) {
  const now = ctx.time
  const color = read ? COLORS.request : COLORS.write
  const up = APPS.slice(0, s.planned).filter((id) => !ctx.failed.has(id))
  const fail = (hops: string[]) => {
    s.m.errors.mark(now, w)
    ctx.emit({ hops, color, speed: FAST, dropAt: hops.length - 1, dropTag: '503' })
  }
  if (!up.length) return fail(['users', 'lb'])
  const app = up[s.turn++ % up.length]
  const srv = s.apps[app]
  if (!take(srv, w, REAL_CAP, now)) {
    if (now - srv.warned > 2) {
      srv.warned = now
      ctx.log(app, `${at(now)} WARN feed-api: at capacity (${whole(REAL_CAP)} req/s), answering 503`, 'err')
      ctx.log('lb', `${at(now)} [error] upstream ${IPS[APPS.indexOf(app)]}:3000 returned 503 while reading response header`, 'warn')
    }
    return fail(['users', 'lb', app])
  }
  const appMs = SERVICE / (1 - Math.min(busy(srv, REAL_CAP, now), 0.95))
  let toDb = !read || ctx.failed.has('cache')
  if (!toDb) {
    s.miss += 1 - hitRate(estimateOf(ctx.params).hotGB)
    if (s.miss >= 1) [s.miss, toDb] = [s.miss - 1, true]
  }
  if (toDb && (ctx.failed.has('db') || !take(s.db, w, DB_CAP, now))) {
    if (!ctx.failed.has('db') && now - s.db.warned > 2) {
      s.db.warned = now
      ctx.log('db', `${at(now)} UTC [2211] FATAL:  sorry, too many clients already`, 'err')
    }
    return fail(['users', 'lb', app, 'db'])
  }
  if (toDb) s.m.queries.mark(now, w)
  if (read) {
    const dbMs = toDb ? DB_SERVICE / (1 - Math.min(busy(s.db, DB_CAP, now), 0.95)) : 0.4
    s.lat = [...s.lat.slice(-29), (appMs + dbMs) * (0.9 + 0.2 * ctx.rand())]
  }
  ctx.emit({ hops: ['users', 'lb', app, toDb ? 'db' : 'cache'], color, back: true, backColor: read && toDb ? COLORS.miss : COLORS.hit, speed: FAST })
}

export const estimation: Scenario<S> = {
  init: (_scene, params) => ({
    acc: { view: { t: 0 }, up: { t: 0 } },
    turn: 0,
    miss: 0,
    planned: estimateOf(params).running,
    nextLog: 1,
    apps: Object.fromEntries(APPS.map((id) => [id, box()])),
    db: box(),
    lat: [],
    fill: {},
    m: { views: new Meter(), ups: new Meter(), errors: new Meter(), queries: new Meter(), out: new Meter(), in: new Meter() },
  }),

  tick(s, ctx, dt) {
    const e = estimateOf(ctx.params)
    if (e.running !== s.planned) {
      s.planned = e.running
      ctx.log('lb', `${at(ctx.time)} [notice] 1#1: signal process started (nginx -s reload): upstream feed_api has ${e.running} server${e.running > 1 ? 's' : ''}`, 'info')
    }
    // The real busiest hour: TRUE_PEAK times the day's average, whatever peak factor the estimate assumed.
    const views = e.avgViews * TRUE_PEAK * ctx.traffic
    const ups = e.avgUps * TRUE_PEAK * ctx.traffic
    const photo = e.sizeKB * 1e3
    every(s.acc.view, views / VIEW_DOT, dt, () => {
      s.m.views.mark(ctx.time, VIEW_DOT)
      // The phone downloads the photos straight from the object store; the feed request goes to the API.
      const down = ctx.failed.has('s3')
      if (!down) s.m.out.mark(ctx.time, VIEW_DOT * photo)
      ctx.emit({ hops: ['users', 's3'], color: COLORS.request, back: true, backColor: COLORS.hit, speed: FAST, dropAt: down ? 1 : undefined })
      route(s, ctx, VIEW_DOT, true)
    })
    every(s.acc.up, ups / UP_DOT, dt, () => {
      s.m.ups.mark(ctx.time, UP_DOT)
      const down = ctx.failed.has('s3')
      if (!down) s.m.in.mark(ctx.time, UP_DOT * photo)
      ctx.emit({ hops: ['users', 's3'], color: COLORS.write, back: true, backColor: COLORS.hit, speed: FAST, dropAt: down ? 1 : undefined })
      route(s, ctx, UP_DOT, false)
    })
    s.fill = Object.fromEntries(APPS.map((id) => [id, busy(s.apps[id], REAL_CAP, ctx.time)]))
    if (ctx.time >= s.nextLog) {
      s.nextLog = ctx.time + 3
      const ms = s.lat.length ? s.lat[s.lat.length - 1] : 12
      const ip = `100.64.${Math.floor(ctx.rand() * 250)}.${Math.floor(ctx.rand() * 250)}`
      ctx.log('lb', `${ip} - - [17/Nov/2026:${at(ctx.time)} +0000] "GET /api/feed?limit=20 HTTP/2.0" 200 ${4000 + Math.floor(ctx.rand() * 900)} rt=${(ms / 1000).toFixed(3)}`, 'info')
    }
  },

  loads: (s) => s.fill,

  stats(s, ctx) {
    const e = estimateOf(ctx.params)
    const now = ctx.time
    const views = s.m.views.rate(now)
    const ups = s.m.ups.rate(now)
    const errors = s.m.errors.rate(now)
    const lat = s.lat.length ? s.lat.reduce((a, b) => a + b, 0) / s.lat.length : 0
    const [rv, ru] = [s.m.views.rate(now, 10), s.m.ups.rate(now, 10)]
    const ratio = ru > 0 ? rv / ru : 0
    const hot = e.hotGB
    const hit = ctx.failed.has('cache') ? 0 : Math.round(hitRate(hot) * 100)
    const dbLoad = Math.round(busy(s.db, DB_CAP, now) * 100)
    const perSec = (node: string | undefined, label: string, n: number, bad = false): Stat => ({ node, label, value: whole(n), num: Math.round(n), tone: bad ? 'bad' : undefined })
    const est = (node: string, label: string, value: string, n: number): Stat => ({ node, label: `Estimate: ${label}`, value, num: n })
    return [
      { node: 'users', label: 'Daily active users', value: `${num(e.dau / 1e6)} million`, num: e.dau / 1e6 },
      perSec('users', 'Views / s', views),
      perSec('users', 'Uploads / s', ups),
      { node: 'users', label: 'Read : write', value: ratio ? `${Math.round(ratio)} : 1` : '–', num: Math.round(ratio) },
      est('users', 'average / s', whole(e.avg), Math.round(e.avg)),
      perSec('lb', 'Requests / s', views + ups),
      perSec('lb', 'Errors / s', errors, errors > 0),
      { node: 'lb', label: 'Response time', value: lat ? `${Math.round(lat)} ms` : '–', num: Math.round(lat), tone: lat > 50 ? 'bad' : undefined },
      est('lb', 'peak / s', whole(e.peak), Math.round(e.peak)),
      est('lb', 'app servers', e.needed > APPS.length ? `${e.needed}, but the rack holds ${APPS.length}` : `${e.needed} (${whole(e.peak)} ÷ ${whole(e.perServer * HEADROOM)})`, e.needed),
      ...APPS.flatMap((id, i): Stat[] => {
        const down = ctx.failed.has(id)
        const load = i < s.planned && !down ? Math.round(busy(s.apps[id], REAL_CAP, now) * 100) : 0
        const state = down ? 'down' : i < s.planned ? 'serving' : 'spare'
        return [
          { node: id, label: 'State', value: state, tone: down ? 'bad' : i < s.planned ? 'good' : 'neutral' },
          { node: id, label: 'Load', value: `${load}% of ${whole(REAL_CAP)} / s`, num: load, tone: load >= 99 ? 'bad' : undefined },
        ]
      }),
      { node: 'cache', label: 'Hit rate', value: `${hit}%`, num: hit, tone: hit < 85 ? 'bad' : 'good' },
      { node: 'cache', label: 'Hot set', value: `${Math.round(hot)} of ${REDIS_GB} GB`, num: Math.round(hot), tone: hot > REDIS_GB ? 'bad' : undefined },
      est('cache', 'cache memory', bytes(hot * 1e9), hot),
      perSec('db', 'Queries / s', s.m.queries.rate(now)),
      { node: 'db', label: 'Load', value: `${dbLoad}% of ${whole(DB_CAP)} / s`, num: dbLoad, tone: dbLoad >= 99 ? 'bad' : undefined },
      est('db', 'database shards', `${e.shards} (${num(e.recordsTB, 1)} TB in ${YEARS} years)`, e.shards),
      { node: 's3', label: 'Data out', value: `${bytes(s.m.out.rate(now))}/s`, num: s.m.out.rate(now) / 1e9 },
      { node: 's3', label: 'Disk writes', value: `${bytes(s.m.in.rate(now) * COPIES)}/s (${COPIES} x ${bytes(s.m.in.rate(now))}/s)`, num: (s.m.in.rate(now) * COPIES) / 1e6 },
      est('s3', 'storage a day', bytes(e.dayBytes), e.dayBytes / 1e12),
      est('s3', 'storage a year', bytes(e.yearBytes), e.yearBytes / 1e15),
      est('s3', 'out at peak', `${bytes(e.outPeak)}/s (${whole((e.outPeak * 8) / 1e9)} Gbit/s)`, e.outPeak / 1e9),
    ]
  },

  config(s, ctx) {
    const e = estimateOf(ctx.params)
    const servers = APPS.slice(0, s.planned).map((id, i) => `    server ${IPS[i]}:3000 max_fails=3 fail_timeout=10s;${ctx.failed.has(id) ? '  # down' : ''}`)
    const files: ConfigFile[] = [
      {
        node: 'lb',
        path: '/etc/nginx/conf.d/pics.conf',
        text: [
          `# Capacity plan: ${whole(e.peak)} req/s at peak / (${whole(e.perServer)} x ${HEADROOM}) = ${e.needed} server${e.needed > 1 ? 's' : ''}${e.needed > APPS.length ? ` (rack holds ${APPS.length})` : ''}`,
          'upstream feed_api {',
          ...servers,
          '    keepalive 64;',
          '}',
          '',
          'server {',
          '    listen 443 ssl;',
          '    http2 on;',
          '    server_name api.pics.example.com;',
          '    location /api/ {',
          '        proxy_pass http://feed_api;',
          '        proxy_next_upstream error timeout http_503;',
          '    }',
          '}',
        ].join('\n'),
      },
      {
        node: 'cache',
        path: '/etc/redis/redis.conf',
        text: [
          'bind 10.0.2.10',
          'port 6379',
          `# Hot set: 20% of ${whole(e.dau * e.views)} views a day x ${RECORD_KB} KB = ${Math.round(e.hotGB)} GB`,
          `maxmemory ${REDIS_GB}gb`,
          'maxmemory-policy allkeys-lru',
          'save ""',
          'appendonly no',
        ].join('\n'),
      },
      {
        node: 's3',
        path: '/etc/ceph/ceph.conf',
        text: [
          '[global]',
          'fsid = 6f1c2a9e-3b7d-4c61-9e0a-52d8b1f4a7c3',
          'mon_host = 10.0.3.11,10.0.3.12,10.0.3.13',
          `osd_pool_default_size = ${COPIES}`,
          'osd_pool_default_min_size = 2',
          '',
          '[client.rgw.pics]',
          'rgw_frontends = beast port=7480',
          `# ${bytes(e.sizeKB * 1e3)} a photo x ${whole(e.dau * UPLOADS)} a day x ${COPIES} copies = ${bytes(e.dayBytes)} a day`,
        ].join('\n'),
      },
      {
        node: 'db',
        path: '/etc/postgresql/16/main/postgresql.conf',
        text: [
          "listen_addresses = '10.0.2.20'",
          'max_connections = 400',
          'shared_buffers = 64GB',
          'effective_cache_size = 192GB',
          `# photos: ${whole(e.dau * UPLOADS)} new rows a day x ${RECORD_KB} KB; ${num(e.recordsTB, 1)} TB in ${YEARS} years`,
        ].join('\n'),
      },
    ]
    return files
  },

  onCommand(_s, id, ctx) {
    const e = estimateOf(ctx.params)
    const out = (lines: string[], tone: 'info' | 'ok' | 'warn' | 'err' = 'info') => lines.forEach((l) => ctx.print(l, tone))
    if (id === 'plan') {
      const peakFactor = p(ctx.params, 'peak', 3)
      out([
        `daily active users       ${whole(e.dau)}`,
        `views per user a day     ${e.views}, uploads per user a day ${UPLOADS}`,
        `average views / s        ${whole(e.dau)} x ${e.views} / 86,400 = ${whole(e.avgViews)}`,
        `average uploads / s      ${whole(e.dau)} x ${UPLOADS} / 86,400 = ${whole(e.avgUps)}`,
        `peak (x ${peakFactor})              ${whole(e.peak)} requests / s`,
        `read : write             ${Math.round(e.views / UPLOADS)} : 1`,
        `app servers              ${whole(e.peak)} / (${whole(e.perServer)} x ${HEADROOM}) = ${num(e.peak / (e.perServer * HEADROOM), 2)} -> ${e.needed}`,
        `storage per day          ${whole(e.dau * UPLOADS)} x ${bytes(e.sizeKB * 1e3)} x ${COPIES} copies = ${bytes(e.dayBytes)}`,
        `storage per year         ${bytes(e.yearBytes)}`,
        `bandwidth out at peak    ${whole(e.avgViews * peakFactor)} x ${bytes(e.sizeKB * 1e3)} = ${bytes(e.outPeak)}/s`,
        `cache (20% of reads)     ${whole(0.2 * e.dau * e.views)} x ${RECORD_KB} KB = ${bytes(e.hotGB * 1e9)}`,
        `database shards          ${num(e.recordsTB, 1)} TB in ${YEARS} years / ${SHARD_TB} TB = ${e.shards}`,
      ])
      if (e.needed > APPS.length) ctx.print(`warning: the plan needs ${e.needed} app servers; the rack holds ${APPS.length}`, 'warn')
    } else if (id === 'wrk') {
      if (ctx.failed.has('app1')) return out(['unable to connect to 10.0.1.11:3000 Connection refused'], 'err')
      const rps = REAL_CAP * (0.99 + 0.03 * ctx.rand())
      out([
        'Running 30s test @ http://10.0.1.11:3000/api/feed',
        '  8 threads and 256 connections',
        '  Thread Stats   Avg      Stdev     Max   +/- Stdev',
        `    Latency    ${num((256 / rps) * 1000, 2)}ms   12.31ms 214.07ms   71.02%`,
        `    Req/Sec   ${num(rps / 8, 2)}     80.12     0.91k    68.50%`,
        `  ${whole(rps * 30.02).replace(/,/g, '')} requests in 30.02s, ${num((rps * 30 * 4.4) / 1e6, 2)}MB read`,
        `Requests/sec:   ${rps.toFixed(2)}`,
        `Transfer/sec:     ${num((rps * 4.4) / 1e3, 2)}MB`,
      ])
      ctx.print(`# the plan assumes ${whole(e.perServer)} req/s per server`, e.perServer > REAL_CAP ? 'warn' : 'ok')
    } else if (id === 'redis') {
      if (ctx.failed.has('cache')) return out(['Could not connect to Redis at 10.0.2.10:6379: Connection refused'], 'err')
      const used = Math.min(e.hotGB, REDIS_GB * 0.98) * 2 ** 30
      out([
        '# Memory',
        `used_memory:${Math.round(used)}`,
        `used_memory_human:${(used / 2 ** 30).toFixed(2)}G`,
        `maxmemory:${REDIS_GB * 2 ** 30}`,
        `maxmemory_human:${REDIS_GB}.00G`,
        'maxmemory_policy:allkeys-lru',
        'mem_fragmentation_ratio:1.08',
      ])
      if (e.hotGB > REDIS_GB) ctx.print(`# hot set ${Math.round(e.hotGB)} GB > ${REDIS_GB} GB: keys are being evicted`, 'warn')
    } else if (id === 'ceph') {
      if (ctx.failed.has('s3')) return out(['[errno 110] RADOS timed out (error connecting to the cluster)'], 'err')
      const stored = (e.dayBytes / COPIES) * DAYS_LIVE
      const size = 4.4 * 2 ** 50
      const used = stored * COPIES
      out([
        '--- RAW STORAGE ---',
        'CLASS     SIZE    AVAIL     USED  RAW USED  %RAW USED',
        `hdd    ${pib(size)}  ${pib(Math.max(0, size - used))}  ${pib(used)}   ${pib(used)}      ${num((100 * used) / size, 2)}`,
        '',
        '--- POOLS ---',
        'POOL                      ID   PGS   STORED  OBJECTS     USED',
        `default.rgw.buckets.data   9  4096  ${tib(stored)}  ${num((e.dau * UPLOADS * DAYS_LIVE) / 1e6, 1)}M  ${tib(used)}`,
      ])
      ctx.print(`# ${DAYS_LIVE} days since launch; USED is STORED x ${COPIES} copies`, 'ok')
    }
  },
}
