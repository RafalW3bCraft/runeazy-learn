import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Sessions in Valkey: a key with a sliding TTL, and why it must not share an evicting instance with the cache ──
//
// What the docs say (read 2026-12-15):
// EXPIRE (valkey.io/commands/expire): a key with a timeout is deleted when it elapses; calling EXPIRE on a key that
// already has one updates it ("Refreshing expires", the navigation session pattern). The timeout is cleared only by
// commands that delete or overwrite the value, including DEL, SET and GETSET; HSET, INCR and LPUSH leave it.
// GETEX (valkey.io/commands/getex, since 6.2.0) returns the value and sets EX / PX / EXAT / PXAT or PERSIST in one
// command; SET has KEEPTTL. Key eviction (valkey.io/topics/lru-cache): maxmemory 0 means no limit on 64 bit systems;
// noeviction saves no new values at the limit; allkeys-lru removes the least recently used keys; volatile-lru only
// keys with a TTL, and the volatile policies behave like noeviction when no key qualifies. "The volatile-lru and
// volatile-random policies are mainly useful when you want to use a single instance for both caching and to have a
// set of persistent keys. However it is usually a better idea to run two Valkey instances". LRU is approximated by
// sampling, maxmemory-samples 5. valkey.conf (9.2.2): maxmemory-policy noeviction is the default; at the limit the
// server replies with errors to commands that would use more memory, like SET, and keeps answering reads like GET.
// src/server.c (9.2.2): processCommand runs performEvictions() when maxmemory is set and rejects a command flagged
// DENYOOM with "-OOM command not allowed when used memory > 'maxmemory'." when it fails. src/commands/*.json (9.2.2):
// SET is WRITE and DENYOOM; GETEX and EXPIRE are WRITE without DENYOOM, so refreshing a session still works at the
// limit. INFO: evicted_keys counts keys evicted because of maxmemory.
// GitLab (docs.gitlab.com): Redis is used for cache, queues, shared state, trace chunks, rate limiting, sessions and
// more, and the Linux package can give each class its own instance; only the cache, rate-limiting and repository
// cache instances may be an LRU (maxmemory, allkeys-lru, maxmemory-samples 5).
//
// The story, all this example's numbers: 1000 logins a minute, each session a 4 KB key (250 to a MB) that the app
// refreshes with GETEX ... EX <ttl> on every request; 500 MB of cache entries, each written with a TTL, then a 400 MB
// burst of new cache entries (a cache warm-up after a deploy). One instance with maxmemory 1000mb, or the same
// 1000 MB split into a cache instance (760mb, always allkeys-lru) and a sessions instance (240mb).
// Simplifications: visits are short next to the TTL, so about 1000 x TTL sessions are alive and their idle times are
// spread evenly from 0 to the TTL; every cache entry was read in the last 10 minutes, so to LRU any session idle for
// longer is older than every cache entry; eviction is taken as exact LRU, while Valkey samples maxmemory-samples keys
// and keeps a pool of candidates, which is close to it but not exact; the burst is counted once, as a snapshot at
// its peak; key overhead is inside the 4 KB; replication and persistence buffers are not counted. Writes refused by
// noeviction are counted in MB; with a sessions instance they are all logins. Persistence and replicas are described,
// not modelled.

export type VksessPlacement = 'shared' | 'separate'
export type VksessPolicy = 'allkeys-lru' | 'volatile-lru' | 'noeviction'
export interface VksessSetup { placement: VksessPlacement; policy: VksessPolicy; ttl: number }

/** This example's: new sessions a minute. */
export const VKSESS_LOGINS = 1000
/** This example's: a session key takes 4 KB, so 250 fit in a MB. */
export const VKSESS_PER_MB = 250
/** This example's: cache entries before the burst, and the burst of new ones, in MB. */
export const VKSESS_CACHE_MB = 500
export const VKSESS_BURST_MB = 400
/** This example's: maxmemory of the one shared instance, and of the two instances it is split into. */
export const VKSESS_SHARED_MAX = 1000
export const VKSESS_CACHE_MAX = 760
export const VKSESS_SESS_MAX = 240
/** This example's: every cache entry was read within this many minutes. */
export const VKSESS_HOT_MIN = 10

export function vksessParams(params: Params): VksessSetup {
  const placement = String(p(params, 'placement', 'shared'))
  const policy = String(p(params, 'policy', 'allkeys-lru'))
  return {
    placement: (placement === 'separate' ? 'separate' : 'shared') as VksessPlacement,
    policy: (policy === 'volatile-lru' || policy === 'noeviction' ? policy : 'allkeys-lru') as VksessPolicy,
    ttl: Number(p(params, 'ttl', 30)),
  }
}

export function vksessOutcome(s: VksessSetup) {
  const wanted = VKSESS_LOGINS * s.ttl
  const sessMb = wanted / VKSESS_PER_MB
  // Sessions idle longer than the newest-read cache entry: the oldest keys to LRU.
  const idleMb = Math.max(0, sessMb * (s.ttl - VKSESS_HOT_MIN) / s.ttl)
  const cacheNeed = VKSESS_CACHE_MB + VKSESS_BURST_MB
  const shared = s.placement === 'shared'
  const evicts = s.policy !== 'noeviction'
  let sessOver: number, cacheEvicted = 0, sessEvictedMb = 0, refusedMb = 0
  if (shared) {
    sessOver = Math.max(0, cacheNeed + sessMb - VKSESS_SHARED_MAX)
    if (evicts) {
      // LRU takes the idle sessions first; every key here has a TTL, so volatile-lru picks from the same keys.
      sessEvictedMb = Math.min(sessOver, idleMb)
      cacheEvicted = sessOver - sessEvictedMb
    } else refusedMb = sessOver
  } else {
    cacheEvicted = Math.max(0, cacheNeed - VKSESS_CACHE_MAX)
    sessOver = Math.max(0, sessMb - VKSESS_SESS_MAX)
    if (evicts) sessEvictedMb = sessOver
    else refusedMb = sessOver
  }
  const loggedOut = Math.round(sessEvictedMb * VKSESS_PER_MB)
  const loginsRefused = !shared && !evicts ? Math.round(refusedMb * VKSESS_PER_MB) : 0
  const live = wanted - loggedOut - loginsRefused
  const sessUsed = shared ? null : Math.min(sessMb, VKSESS_SESS_MAX)
  const cacheUsed = shared ? Math.min(cacheNeed + sessMb, VKSESS_SHARED_MAX) : Math.min(cacheNeed, VKSESS_CACHE_MAX)
  // With exact LRU and sessions evicted oldest first, a session idle longer than this is gone.
  const lastIdle = sessEvictedMb > 0 ? Math.round((sessMb - sessEvictedMb) / sessMb * s.ttl * 10) / 10 : s.ttl
  return {
    ...s,
    wanted,
    sessMb,
    idleMb,
    over: sessOver,
    cacheEvicted,
    sessEvictedMb,
    loggedOut,
    refusedMb,
    loginsRefused,
    live,
    sessUsed,
    cacheUsed,
    lastIdle,
    cachePolicy: shared ? s.policy : 'allkeys-lru' as VksessPolicy,
  }
}

type Step = (ctx: SimContext) => void

function vksessSteps(s: VksessSetup): Step[] {
  const o = vksessOutcome(s)
  const home = s.placement === 'shared' ? 'cache' : 'sess'
  const inst = s.placement === 'shared' ? 'the shared instance' : 'the sessions instance'
  const login: Step = (ctx) => {
    ctx.emit({ hops: ['users', 'app'], color: COLORS.request, tag: 'POST /login', back: true, backColor: COLORS.hit, backTag: 'Set-Cookie: sid' })
    ctx.emit({ hops: ['app', home], color: COLORS.request, tag: `SET sess:9f2c EX ${s.ttl * 60}`, back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.3 })
    ctx.log(home, `${VKSESS_LOGINS} logins a minute; each session lives ${s.ttl} min after its last request`, 'info')
    ctx.log('app', `about ${o.wanted} sessions alive: ${o.sessMb} MB`, 'info')
  }
  const refresh: Step = (ctx) => {
    ctx.emit({ hops: ['users', 'app'], color: COLORS.request, tag: 'GET /dashboard', back: true, backColor: COLORS.hit, backTag: '200' })
    ctx.emit({ hops: ['app', home], color: COLORS.request, tag: `GETEX sess:9f2c EX ${s.ttl * 60}`, back: true, backColor: COLORS.hit, backTag: 'session, TTL reset', delay: 0.3 })
    ctx.emit({ hops: ['app', 'cache'], color: COLORS.request, tag: 'GET page:42', back: true, backColor: COLORS.hit, backTag: 'hit', delay: 0.5 })
    ctx.log(home, `every request resets the TTL to ${s.ttl * 60} s`, 'info')
  }
  const burst: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'db'], color: COLORS.miss, tag: 'SELECT (cache miss)', back: true, backColor: COLORS.hit, backTag: 'rows' })
    ctx.emit({ hops: ['app', 'cache'], color: COLORS.request, tag: 'SET page:7731 EX 28800', back: true, backColor: o.refusedMb && s.placement === 'shared' ? COLORS.error : COLORS.hit, backTag: o.refusedMb && s.placement === 'shared' ? '-OOM' : 'OK', delay: 0.3 })
    ctx.log('cache', `a deploy warms the cache: ${VKSESS_BURST_MB} MB of new entries on top of ${VKSESS_CACHE_MB} MB`, 'warn')
    if (s.placement === 'shared') ctx.log('cache', `needs ${VKSESS_CACHE_MB + VKSESS_BURST_MB + o.sessMb} MB, maxmemory is ${VKSESS_SHARED_MAX} MB`, o.over ? 'warn' : 'info')
    else ctx.log('cache', `needs ${VKSESS_CACHE_MB + VKSESS_BURST_MB} MB, maxmemory is ${VKSESS_CACHE_MAX} MB: allkeys-lru evicts ${o.cacheEvicted} MB of cache`, 'info')
  }
  const pressure: Step = (ctx) => {
    if (o.sessEvictedMb > 0) {
      ctx.emit({ hops: ['app', home], color: COLORS.request, tag: 'SET (needs memory)', back: true, backColor: COLORS.hit, backTag: 'OK, after evicting' })
      ctx.log(home, `${s.policy}: ${o.sessEvictedMb} MB of the least recently used keys go, all of them idle sessions`, 'err')
      ctx.log(home, `evicted_keys +${o.loggedOut}: sessions idle more than ${o.lastIdle} min`, 'err')
    } else if (o.refusedMb > 0) {
      ctx.emit({ hops: ['app', home], color: COLORS.request, tag: 'SET (needs memory)', back: true, backColor: COLORS.error, backTag: '-OOM command not allowed' })
      ctx.log(home, `noeviction: ${o.refusedMb} MB of writes refused with OOM`, 'err')
      ctx.log(home, 'GET and GETEX still work: signed-in users keep their sessions', 'ok')
    } else {
      ctx.emit({ hops: ['app', home], color: COLORS.request, tag: 'SET sess:a71e EX ' + s.ttl * 60, back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log(home, `${inst} has room: no session evicted, no write refused`, 'ok')
    }
  }
  const back: Step = (ctx) => {
    if (o.loggedOut > 0) {
      ctx.emit({ hops: ['users', 'app'], color: COLORS.request, tag: 'GET /dashboard', back: true, backColor: COLORS.error, backTag: '302 /login' })
      ctx.emit({ hops: ['app', home], color: COLORS.request, tag: 'GETEX sess:5d10', back: true, backColor: COLORS.miss, backTag: '(nil): evicted', delay: 0.3 })
      ctx.log('users', `${o.loggedOut} users come back from a pause to the sign-in page`, 'err')
    } else if (o.loginsRefused > 0) {
      ctx.emit({ hops: ['users', 'app'], color: COLORS.request, tag: 'POST /login', back: true, backColor: COLORS.error, backTag: '500: session not saved' })
      ctx.log('users', `${o.loginsRefused} logins over ${s.ttl} min could not be saved`, 'err')
    } else {
      ctx.emit({ hops: ['users', 'app'], color: COLORS.request, tag: 'GET /dashboard', back: true, backColor: COLORS.hit, backTag: '200, still signed in' })
      ctx.emit({ hops: ['app', home], color: COLORS.request, tag: 'GETEX sess:5d10', back: true, backColor: COLORS.hit, backTag: 'session', delay: 0.3 })
      ctx.log('users', 'returning users are still signed in', 'ok')
    }
  }
  return [login, refresh, burst, pressure, back, () => {}]
}

/** One step per cycle: a login, a request, the cache burst, memory pressure, a returning user, then a pause. */
export function vksessCycle(round: number, ctx: SimContext) {
  const steps = vksessSteps(vksessParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vksessStats(ctx: SimContext): Stat[] {
  const s = vksessParams(ctx.params)
  const o = vksessOutcome(s)
  const sess: Stat[] = o.sessUsed === null
    ? [{ node: 'sess', label: 'Sessions instance memory', value: 'not used: sessions are shared', tone: 'neutral' }]
    : [
        { node: 'sess', label: 'Sessions instance memory', value: `${o.sessUsed} MB`, num: o.sessUsed, tone: o.over ? 'bad' : 'good' },
        { node: 'sess', label: 'Sessions instance policy', value: s.policy, tone: s.policy === 'noeviction' ? 'good' : 'neutral' },
      ]
  return [
    { node: 'users', label: 'Users logged out', value: String(o.loggedOut), num: o.loggedOut, tone: o.loggedOut ? 'bad' : 'good', failure: o.loggedOut ? 'Live sessions were evicted' : undefined },
    { node: 'users', label: 'Live sessions', value: String(o.live), num: o.live },
    { node: 'app', label: 'Writes refused, OOM', value: `${o.refusedMb} MB`, num: o.refusedMb, tone: o.refusedMb ? 'bad' : 'good', failure: o.refusedMb ? 'Writes refused: OOM' : undefined },
    { node: 'app', label: 'Session memory needed', value: `${o.sessMb} MB`, num: o.sessMb },
    { node: 'cache', label: 'Cache instance memory', value: `${o.cacheUsed} MB`, num: o.cacheUsed },
    { node: 'cache', label: 'Cache entries evicted', value: `${o.cacheEvicted} MB`, num: o.cacheEvicted },
    { node: 'cache', label: 'Cache instance policy', value: o.cachePolicy },
    ...sess,
    { node: 'db', label: 'Rebuilt from the database', value: `${o.cacheEvicted} MB`, num: o.cacheEvicted },
  ]
}

export function vksessConfig(ctx: SimContext): ConfigFile[] {
  const s = vksessParams(ctx.params)
  const o = vksessOutcome(s)
  const example: ConfigFile = {
    node: 'app',
    path: 'this example',
    text: [
      `${VKSESS_LOGINS} logins a minute, 4 KB a session, TTL ${s.ttl} min: ${o.wanted} sessions, ${o.sessMb} MB`,
      `cache: ${VKSESS_CACHE_MB} MB, then a burst of ${VKSESS_BURST_MB} MB, every entry with a TTL`,
      s.placement === 'shared' ? `one instance, maxmemory ${VKSESS_SHARED_MAX}mb` : `two instances: cache ${VKSESS_CACHE_MAX}mb, sessions ${VKSESS_SESS_MAX}mb`,
      `users logged out: ${o.loggedOut}; writes refused: ${o.refusedMb} MB`,
    ].join('\n'),
  }
  if (s.placement === 'shared') {
    return [{
      node: 'cache',
      path: 'valkey.conf (one instance for cache and sessions)',
      text: [`maxmemory ${VKSESS_SHARED_MAX}mb`, `maxmemory-policy ${s.policy}`, 'maxmemory-samples 5'].join('\n'),
    }, example]
  }
  return [{
    node: 'cache',
    path: 'valkey.conf (cache instance)',
    text: [`maxmemory ${VKSESS_CACHE_MAX}mb`, 'maxmemory-policy allkeys-lru', 'maxmemory-samples 5'].join('\n'),
  }, {
    node: 'sess',
    path: 'valkey.conf (sessions instance)',
    text: [`maxmemory ${VKSESS_SESS_MAX}mb`, `maxmemory-policy ${s.policy}`, 'appendonly yes'].join('\n'),
  }, example]
}
