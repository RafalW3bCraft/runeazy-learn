import type { Params } from '../../types'
import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, SPEED, every, p } from '../types'

export const CACHE_MECHANISM_TOPICS = ['http-caching', 'bloom-filters', 'eviction-policies'] as const
export type CacheMechanismTopic = typeof CACHE_MECHANISM_TOPICS[number]
export type CachePolicy = 'max-age' | 'no-cache' | 'no-store' | 'immutable'
export type EvictionPolicy = 'lru' | 'lfu' | 'tinylfu' | 'noeviction'

/** The page loads its script at these seconds; a deploy (when on) replaces v1 with v2 on NGINX at HTTP_DEPLOY_AT. */
export const HTTP_VISITS = [0, 30, 60, 90, 120, 150]
export const HTTP_DEPLOY_AT = 10
/** app.js is 122,880 bytes (0x1e000), so NGINX's ETag is "<mtime hex>-1e000". */
export const APP_JS_KIB = 120
export const HTTP_ETAG = { v1: '"6741c2a0-1e000"', v2: '"6741c2aa-1e000"' } as const
export const HTTP_HASHED = { v1: '/static/app.3f9c2e1a.js', v2: '/static/app.b71d4c08.js' } as const
export const IMMUTABLE_MAX_AGE = 31536000
export type HttpOutcome = 'miss' | 'hit' | 'revalidated' | 'changed'
export interface HttpVisit { t: number; url: string; age: number | null; outcome: HttpOutcome; status: number; conditional: boolean; served: 'v1' | 'v2'; live: 'v1' | 'v2'; old: boolean }

/**
 * Six visits to a page whose script NGINX serves with an ETag, as the browser's HTTP cache (RFC 9111) sees them.
 * A stored response is fresh while its age is below its max-age and is then used without asking NGINX. Once stale,
 * the browser sends If-None-Match with the stored ETag: NGINX answers 304 (no body, age starts again) when the file
 * is unchanged, or 200 with the new file. no-cache stores but checks every time; no-store never stores. With
 * `immutable` the file name carries a content hash, so a deploy changes the URL and the old entry is never asked for.
 */
export function httpCacheTimeline(policy: CachePolicy, maxAge: number, deployed: boolean) {
  const lifetime = policy === 'immutable' ? IMMUTABLE_MAX_AGE : policy === 'max-age' ? maxAge : 0
  let stored: { url: string; version: 'v1' | 'v2'; at: number } | null = null
  const visits: HttpVisit[] = HTTP_VISITS.map((t) => {
    const live = deployed && t >= HTTP_DEPLOY_AT ? 'v2' : 'v1'
    const url = policy === 'immutable' ? HTTP_HASHED[live] : '/static/app.js'
    const entry = stored && stored.url === url ? stored : null
    const age = entry ? t - entry.at : null
    let visit: HttpVisit
    if (!entry || policy === 'no-store') visit = { t, url, age, outcome: 'miss', status: 200, conditional: false, served: live, live, old: false }
    else if (age! < lifetime) visit = { t, url, age, outcome: 'hit', status: 200, conditional: false, served: entry.version, live, old: entry.version !== live }
    else if (entry.version === live) visit = { t, url, age, outcome: 'revalidated', status: 304, conditional: true, served: live, live, old: false }
    else visit = { t, url, age, outcome: 'changed', status: 200, conditional: true, served: live, live, old: false }
    if (policy !== 'no-store' && visit.outcome !== 'hit') stored = { url, version: live, at: t }
    return visit
  })
  const count = (outcome: HttpOutcome) => visits.filter((visit) => visit.outcome === outcome).length
  const bodies = count('miss') + count('changed')
  return { visits, hits: count('hit'), originRequests: visits.length - count('hit'), notModified: count('revalidated'), bodies, kib: bodies * APP_JS_KIB, oldCopies: visits.filter((visit) => visit.old).length }
}

export function cacheControlHeader(policy: CachePolicy, maxAge: number) {
  return policy === 'immutable' ? `max-age=${IMMUTABLE_MAX_AGE}, immutable` : policy === 'max-age' ? `max-age=${maxAge}` : policy
}

/** Seeded noncryptographic hash for the finite membership and frequency examples. */
function hashIndex(key: string, seed: number, width: number) {
  let hash = (2166136261 ^ Math.imul(seed, 0x9e3779b9)) >>> 0
  for (let index = 0; index < key.length; index++) hash = Math.imul(hash ^ key.charCodeAt(index), 16777619) >>> 0
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35)
  return ((hash ^ (hash >>> 16)) >>> 0) % width
}
export function bloomPositions(key: string, hashes: number, width: number) {
  return Array.from({ length: hashes }, (_, seed) => hashIndex(key, seed, width))
}
export function bloomFixture(width: number, hashes: number, members: number) {
  const bits = Array.from({ length: width }, () => 0)
  const inserted = Array.from({ length: members }, (_, index) => `item-${index}`)
  for (const key of inserted) for (const position of bloomPositions(key, hashes, width)) bits[position] = 1
  const contains = (key: string) => bloomPositions(key, hashes, width).every((position) => bits[position] === 1)
  const probes = Array.from({ length: 32 }, (_, index) => ({ key: `absent-${index}`, positive: contains(`absent-${index}`) }))
  return { bits, inserted, probes, falsePositives: probes.filter((probe) => probe.positive).length, falseNegatives: inserted.filter((key) => !contains(key)).length }
}

interface Resident { key: string; frequency: number; last: number }
export function evictionTrace(policy: EvictionPolicy, capacity: number, scanLength: number) {
  const requests = ['a', 'a', 'a', 'b', 'b', 'c', ...Array.from({ length: scanLength }, (_, index) => `scan-${index}`), 'a', 'b', 'a', 'b', 'c']
  const resident = new Map<string, Resident>()
  const sketch = Array.from({ length: 4 }, () => Array.from({ length: 32 }, () => 0))
  const estimate = (key: string) => Math.min(...sketch.map((row, seed) => row[hashIndex(key, seed, row.length)]))
  let hits = 0
  let ages = 0
  const trace = requests.map((key, index) => {
    if (index > 0 && index % 32 === 0) {
      for (const row of sketch) for (let cell = 0; cell < row.length; cell++) row[cell] = Math.floor(row[cell] / 2)
      ages++
    }
    for (let seed = 0; seed < sketch.length; seed++) {
      const cell = hashIndex(key, seed, sketch[seed].length)
      sketch[seed][cell] = Math.min(15, sketch[seed][cell] + 1)
    }
    const entry = resident.get(key)
    if (entry) {
      hits++
      entry.frequency++
      entry.last = index
      return { key, action: 'hit', victim: '', estimate: estimate(key), victimEstimate: 0, resident: [...resident.keys()] }
    }
    let victim = ''
    let victimEstimate = 0
    let action = 'insert'
    if (resident.size === capacity) {
      const candidates = [...resident.values()].sort((a, b) => (policy === 'lfu' ? a.frequency - b.frequency : 0) || a.last - b.last)
      victim = candidates[0].key
      victimEstimate = estimate(victim)
      action = policy === 'noeviction' ? 'oom' : policy === 'tinylfu' && estimate(key) <= victimEstimate ? 'reject admission' : 'replace'
      if (policy === 'noeviction') victim = ''
      if (action === 'replace') resident.delete(victim)
    }
    if (action === 'insert' || action === 'replace') resident.set(key, { key, frequency: 1, last: index })
    return { key, action, victim, estimate: estimate(key), victimEstimate, resident: [...resident.keys()] }
  })
  return { hits, misses: requests.length - hits, trace, sketch, ages }
}

export function cacheMechanismReading(topic: CacheMechanismTopic, params: Params) {
  switch (topic) {
    case 'http-caching': {
      const run = httpCacheTimeline(p(params, 'policy', 'max-age') as CachePolicy, p(params, 'maxAge', 60), p(params, 'deploy', false))
      return { label: 'Origin requests', value: run.originRequests, detail: `${run.notModified} answered 304` }
    }
    case 'bloom-filters': {
      const bloom = bloomFixture(p(params, 'bits', 16), p(params, 'hashes', 3), p(params, 'members', 8))
      return { label: 'False positives', value: bloom.falsePositives, detail: '32 known-absent query keys' }
    }
    case 'eviction-policies': {
      const cache = evictionTrace(p(params, 'policy', 'lru') as EvictionPolicy, p(params, 'capacity', 3), p(params, 'scan', 8))
      return { label: 'Cache hits', value: cache.hits, detail: `${cache.misses} PostgreSQL reads` }
    }
  }
}

/** Seconds a packet takes along one edge of the scene at normal speed. */
function leg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((node) => node.id === from)?.pos, b = ctx.scene.nodes.find((node) => node.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}

/** Animation seconds per simulated second of the page's three minutes. */
const HTTP_SECOND = 0.09
const kib = (n: number) => `${n} KiB`

/**
 * The six visits, one round: the page asks the browser cache for app.js. A fresh entry answers at once (green);
 * a stale one sends If-None-Match to NGINX and gets 304 back (blue) or a new body (orange); a miss downloads the
 * whole file (orange). The deploy (when on) copies v2 onto NGINX ten seconds in.
 */
function httpCycle(_round: number, ctx: SimContext) {
  const policy = p(ctx.params, 'policy', 'max-age') as CachePolicy, maxAge = p(ctx.params, 'maxAge', 60), deployed = p(ctx.params, 'deploy', false)
  const run = httpCacheTimeline(policy, maxAge, deployed)
  if (deployed) {
    ctx.emit({ hops: ['deploy', 'nginx'], color: COLORS.sync, tag: 'rsync v2', delay: HTTP_DEPLOY_AT * HTTP_SECOND })
    ctx.log('deploy', `rsync -a dist/ web1:/srv/shop/static/  ${policy === 'immutable' ? 'app.b71d4c08.js' : 'app.js'} (v2)`, 'info')
  }
  const name = (url: string) => url.replace('/static/', '')
  for (const visit of run.visits) {
    const delay = visit.t * HTTP_SECOND + 0.2
    if (visit.outcome === 'hit') {
      ctx.emit({ hops: ['page', 'cache'], color: COLORS.request, tag: `GET ${name(visit.url)}`, delay, back: true, backColor: COLORS.hit, backTag: visit.old ? 'old v1' : 'disk cache', tagTone: visit.old ? 'warn' : 'ok' })
      ctx.log('page', `GET ${visit.url} 200 (from disk cache) age=${visit.age}s ${visit.served}${visit.old ? ', v2 is live' : ''}`, visit.old ? 'warn' : 'ok')
      continue
    }
    const etag = HTTP_ETAG[visit.served === visit.live && visit.outcome === 'revalidated' ? visit.live : 'v1']
    ctx.emit({ hops: ['page', 'cache', 'nginx'], color: visit.conditional ? COLORS.sync : COLORS.request, tag: visit.conditional ? 'If-None-Match' : `GET ${name(visit.url)}`, delay, back: true,
      backColor: visit.outcome === 'revalidated' ? COLORS.sync : COLORS.miss, backTag: visit.outcome === 'revalidated' ? '304' : `200 ${kib(APP_JS_KIB)}` })
    if (visit.conditional) ctx.log('cache', `stale after ${visit.age}s: If-None-Match: ${etag}`, 'info')
    ctx.log('nginx', `10.0.4.21 - - "GET ${visit.url} HTTP/2.0" ${visit.status} ${visit.status === 304 ? 0 : APP_JS_KIB * 1024} "Chrome/131"`, visit.status === 304 ? 'ok' : 'info')
  }
  return (HTTP_VISITS[HTTP_VISITS.length - 1] + 30) * HTTP_SECOND + leg(ctx, 'page', 'cache') + leg(ctx, 'cache', 'nginx') * 2 + 1.5
}

function httpStats(ctx: SimContext): Stat[] {
  const deployed = p(ctx.params, 'deploy', false)
  const run = httpCacheTimeline(p(ctx.params, 'policy', 'max-age') as CachePolicy, p(ctx.params, 'maxAge', 60), deployed)
  return [
    { node: 'page', label: 'Old copies', value: String(run.oldCopies), num: run.oldCopies, tone: run.oldCopies ? 'bad' : 'good' },
    { node: 'cache', label: 'Cache hits', value: String(run.hits), num: run.hits },
    { node: 'nginx', label: 'Origin requests', value: String(run.originRequests), num: run.originRequests },
    { node: 'nginx', label: '304 answers', value: String(run.notModified), num: run.notModified },
    { node: 'nginx', label: 'KiB sent', value: String(run.kib), num: run.kib },
    { node: 'deploy', label: 'Live', value: deployed ? 'v2' : 'v1' },
  ]
}

function httpConfig(ctx: SimContext) {
  const policy = p(ctx.params, 'policy', 'max-age') as CachePolicy, maxAge = p(ctx.params, 'maxAge', 60)
  const run = httpCacheTimeline(policy, maxAge, p(ctx.params, 'deploy', false))
  const location = policy === 'immutable' ? 'location ~* "\\.[0-9a-f]{8}\\.js$"' : 'location /static/'
  return [
    { node: 'nginx', path: '/etc/nginx/conf.d/shop.conf', text: `server {\n    listen 443 ssl;\n    http2 on;\n    server_name shop.example.com;\n    root /srv/shop;\n\n    ${location} {\n        etag on;    # ETag "<mtime>-<size>", 304 on If-None-Match\n        add_header Cache-Control "${cacheControlHeader(policy, maxAge)}";\n    }\n\n    location = /index.html {\n        add_header Cache-Control "no-cache";\n    }\n}` },
    { node: 'cache', path: 'DevTools > Network: app.js', text: ['time  status  size          age', ...run.visits.map((visit) => `${String(visit.t).padStart(3)} s  ${visit.status}     ${visit.outcome === 'hit' ? '(disk cache)' : visit.status === 304 ? '0.3 kB      ' : `${APP_JS_KIB} kB      `}  ${visit.age ?? '-'}`)].join('\n') },
  ]
}

/** Redis keys for the trace: three hot product pages, then the crawler's one-use keys. */
const EVICTION_HOT: Record<string, string> = { a: 'p:7', b: 'p:12', c: 'p:31' }
export const evictionKey = (key: string) => EVICTION_HOT[key] ?? `p:${500 + Number(key.slice(5))}`
const POLICY_NAME: Record<EvictionPolicy, string> = { lru: 'allkeys-lru', lfu: 'allkeys-lfu', noeviction: 'noeviction', tinylfu: 'tinylfu' }
function evictionRun(ctx: SimContext) {
  const policy = p(ctx.params, 'policy', 'lru') as EvictionPolicy, capacity = p(ctx.params, 'capacity', 3), scan = p(ctx.params, 'scan', 8)
  const run = evictionTrace(policy, capacity, scan)
  const count = (action: string) => run.trace.filter((event) => event.action === action).length
  return { ...run, policy, capacity, scan, evictions: count('replace'), oom: count('oom'), hitsAfter: run.trace.slice(6 + scan).filter((event) => event.action === 'hit').length }
}

/**
 * One request of the trace per call: shoppers read p:7, p:12 and p:31, the crawler reads each of its keys once,
 * then shoppers come back. The product API asks Redis first (GET); a hit answers at once (green). A miss returns
 * nil (orange), the API reads PostgreSQL and writes the page back with SET (blue). When Redis is full it evicts
 * by maxmemory-policy first, or under noeviction refuses the SET with an OOM error (red).
 */
function evictionCycle(round: number, ctx: SimContext) {
  const run = evictionRun(ctx)
  const index = round % run.trace.length, event = run.trace[index]
  const from = event.key.startsWith('scan-') ? 'crawler' : 'shoppers', key = evictionKey(event.key), id = key.slice(2)
  const toApp = leg(ctx, from, 'app'), toRedis = leg(ctx, 'app', 'redis'), toPg = leg(ctx, 'app', 'postgres')
  const sofar = run.trace.slice(0, index + 1)
  ctx.emit({ hops: [from, 'app'], color: COLORS.request, tag: `GET /p/${id}` })
  const asked = toApp
  if (event.action === 'hit') {
    ctx.emit({ hops: ['app', 'redis'], color: COLORS.request, tag: `GET ${key}`, delay: asked, back: true, backColor: COLORS.hit, backTag: 'hit' })
    ctx.emit({ hops: ['app', from], color: COLORS.hit, tag: '200', reply: true, delay: asked + toRedis * 2 })
    ctx.log('redis', `"GET" "${key}"  keyspace_hits:${sofar.filter((e) => e.action === 'hit').length}`, 'ok')
    return 2
  }
  ctx.emit({ hops: ['app', 'redis'], color: COLORS.request, tag: `GET ${key}`, delay: asked, back: true, backColor: COLORS.miss, backTag: '(nil)' })
  const read = asked + toRedis * 2
  ctx.emit({ hops: ['app', 'postgres'], color: COLORS.miss, tag: 'SELECT', delay: read, back: true, backColor: COLORS.miss, backTag: '1 row' })
  ctx.log('postgres', `statement: SELECT body FROM product_pages WHERE id = ${id}`, 'info')
  const write = read + toPg * 2
  if (event.action === 'oom') {
    ctx.emit({ hops: ['app', 'redis'], color: COLORS.sync, tag: `SET ${key}`, delay: write, back: true, backColor: COLORS.error, backTag: 'OOM' })
    ctx.log('app', `redis SET ${key}: OOM command not allowed when used memory > 'maxmemory'.`, 'err')
  } else {
    ctx.emit({ hops: ['app', 'redis'], color: COLORS.sync, tag: `SET ${key}`, delay: write, back: true, backColor: COLORS.sync, backTag: 'OK' })
    if (event.action === 'replace') ctx.log('redis', `${POLICY_NAME[run.policy]} evicted ${evictionKey(event.victim)}  evicted_keys:${sofar.filter((e) => e.action === 'replace').length}`, 'warn')
    else ctx.log('redis', `"SET" "${key}"  keys:${event.resident.length}`, 'info')
  }
  ctx.emit({ hops: ['app', from], color: COLORS.miss, tag: '200', reply: true, delay: write + toRedis * 2 })
  return 2
}

function evictionStats(ctx: SimContext): Stat[] {
  const run = evictionRun(ctx)
  return [
    { node: 'redis', label: 'Cache hits', value: String(run.hits), num: run.hits },
    { node: 'redis', label: 'Evictions', value: String(run.evictions), num: run.evictions },
    { node: 'postgres', label: 'Origin reads', value: String(run.misses), num: run.misses },
    { node: 'app', label: 'OOM errors', value: String(run.oom), num: run.oom, tone: run.oom ? 'bad' : 'good' },
    { node: 'shoppers', label: 'Hits after crawl', value: String(run.hitsAfter), num: run.hitsAfter },
    { node: 'crawler', label: 'Crawler keys', value: String(run.scan), num: run.scan },
  ]
}

function evictionConfig(ctx: SimContext): ConfigFile[] {
  const run = evictionRun(ctx)
  return [
    { node: 'redis', path: '/etc/redis/redis.conf', text: `# sized so that ${run.capacity} cached product pages fit\nmaxmemory ${run.capacity}mb\nmaxmemory-policy ${POLICY_NAME[run.policy]}\nmaxmemory-samples 5    # keys sampled per eviction (default)\nlfu-log-factor 10      # LFU counter growth (default)\nlfu-decay-time 1       # minutes per counter decay (default)` },
    { node: 'redis', path: 'redis-cli INFO stats', text: `keyspace_hits:${run.hits}\nkeyspace_misses:${run.misses}\nevicted_keys:${run.evictions}\n\n${run.trace.map((event) => `${evictionKey(event.key).padEnd(6)} ${event.action === 'hit' ? 'hit' : event.action === 'oom' ? 'miss, SET refused (OOM)' : event.action === 'replace' ? `miss, evicted ${evictionKey(event.victim)}` : 'miss, stored'}`).join('\n')}` },
  ]
}

type Rebuilt = { cycle: (round: number, ctx: SimContext) => number; stats: (ctx: SimContext) => Stat[]; config: (ctx: SimContext) => ConfigFile[] }
const REBUILT: Partial<Record<CacheMechanismTopic, Rebuilt>> = {
  'http-caching': { cycle: httpCycle, stats: httpStats, config: httpConfig },
  'eviction-policies': { cycle: evictionCycle, stats: evictionStats, config: evictionConfig },
}

interface State { signature: string; timer: { t: number }; cursor: number; elapsed: number; next: number }
export function cacheMechanismScenario(topic: CacheMechanismTopic): Scenario<State> {
  const rebuilt = REBUILT[topic]
  return {
    init: () => ({ signature: '', timer: { t: 0 }, cursor: 0, elapsed: 0, next: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (signature !== state.signature) {
        state.signature = signature
        state.timer.t = 0
        state.cursor = 0
        state.elapsed = 0
        state.next = 0
      }
      if (rebuilt) {
        state.elapsed += dt
        if (state.elapsed >= state.next) state.next = state.elapsed + rebuilt.cycle(state.cursor++, ctx)
        return
      }
      every(state.timer, topic === 'bloom-filters' ? ctx.traffic : ctx.traffic * 2, dt, () => {
        if (topic === 'bloom-filters') {
          const bloom = bloomFixture(p(ctx.params, 'bits', 16), p(ctx.params, 'hashes', 3), p(ctx.params, 'members', 8))
          // Reads of stored keys and of absent keys, interleaved, then again: a storage engine checks its filter
          // before every disk read. A "no" skips the disk; a "maybe" pays for one.
          const reads = [...bloom.probes.map((probe) => ({ key: probe.key, member: false, positive: probe.positive })), ...bloom.inserted.map((key) => ({ key, member: true, positive: true }))]
          const read = reads[state.cursor % reads.length]
          if (!read.positive) ctx.emit({ hops: ['client', 'engine', 'filter'], color: COLORS.hit, tag: `GET ${read.key}`, back: true, backColor: COLORS.hit, backTag: 'no: skip disk' })
          else {
            ctx.emit({ hops: ['client', 'engine', 'filter'], color: COLORS.request, tag: `GET ${read.key}`, back: true, backColor: COLORS.request })
            ctx.emit({ hops: ['engine', 'disk'], color: read.member ? COLORS.request : COLORS.miss, delay: 0.6, back: true, backColor: read.member ? COLORS.hit : COLORS.miss, backTag: read.member ? 'found' : 'wasted read' })
            if (!read.member) ctx.log('disk', `false positive: ${read.key} passed the filter, SSTable read found nothing`, 'warn')
          }
        }
        state.cursor++
      })
    },
    stats(_state, ctx): Stat[] {
      if (rebuilt) return rebuilt.stats(ctx)
      const reading = cacheMechanismReading(topic, ctx.params)
      if (topic === 'bloom-filters') {
        const bloom = bloomFixture(p(ctx.params, 'bits', 16), p(ctx.params, 'hashes', 3), p(ctx.params, 'members', 8))
        return [
          { node: 'filter', label: 'Bits set', value: `${bloom.bits.reduce((sum, bit) => sum + bit, 0)} / ${bloom.bits.length}` },
          { node: 'disk', label: 'False positives', value: String(bloom.falsePositives), num: bloom.falsePositives },
          { node: 'engine', label: 'Disk reads skipped', value: `${bloom.probes.length - bloom.falsePositives} of ${bloom.probes.length}`, num: bloom.probes.length - bloom.falsePositives },
          { node: 'client', label: 'False negatives', value: String(bloom.falseNegatives), num: bloom.falseNegatives },
        ]
      }
      return [
        { node: 'result', label: reading.label, value: String(reading.value), num: reading.value },
        { node: 'control', label: 'Workload state', value: reading.detail },
      ]
    },
    config(_state, ctx) {
      if (rebuilt) return rebuilt.config(ctx)
      if (topic === 'bloom-filters') {
        const bloom = bloomFixture(p(ctx.params, 'bits', 16), p(ctx.params, 'hashes', 3), p(ctx.params, 'members', 8))
        return [{ node: 'filter', path: '/var/lib/cassandra/data/shop/users/nb-1-big-Filter.db', text: `bits=${bloom.bits.join('')}\n${bloom.inserted.map((key) => `${key}: ${bloomPositions(key, p(ctx.params, 'hashes', 3), bloom.bits.length).join(',')}`).join('\n')}\n${bloom.probes.map((probe) => `${probe.key}: ${probe.positive ? 'maybe present' : 'definitely absent'}`).join('\n')}` }]
      }
      return []
    },
  }
}
