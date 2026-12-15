import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Clearing one cache bin in Valkey: KEYS, SCAN in a script, SCAN from the app, or no walk at all ──
//
// What the documentation and source say (Valkey 9.2.2, read 2026-12-15):
// valkey.io/commands/keys: KEYS is O(N) in the number of keys in the database; "Valkey running on an entry level
// laptop can scan a 1 million key database in 40 milliseconds"; it "may ruin performance when it is executed against
// large databases"; ACL categories @dangerous, @keyspace, @read, @slow.
// valkey.io/commands/scan: O(1) for every call, O(N) for a full iteration; the server returns a cursor to pass to the
// next call and the iteration ends when it returns 0; the default COUNT is 10 and COUNT is a hint for the work done
// per call; a full iteration returns every element present from start to end, may return an element more than once,
// and MATCH and TYPE filter after the keys are retrieved. src/db.c (9.2.2): DEFAULT_SCAN_COMMAND_COUNT 10;
// scanGenericCommandWithOptions keeps scanning while data.sampled < count, and keysScanCallback counts every key it
// visits as sampled before the MATCH filter, so a call visits about COUNT keys whether or not they match;
// maxiterations = count * 10 bounds the empty buckets visited; an expired key SCAN meets is deleted
// (expireIfNeededWithDictIndex), while keysCommand only skips expired keys.
// valkey.conf (9.2.2): busy-reply-threshold 5000 (alias lua-time-limit): once an EVAL script or function has run
// this many milliseconds, the server replies to most commands with a BUSY error.
// The story is the Drupal Redis module. In 7.x-3.x a cache bin is cleared by deleteByPrefix(), an EVAL of
// `local keys = redis.call("KEYS", ARGV[1])` and a DEL for each key (lib/Redis/Cache/Base.php). Issue #2851625
// (2017) reports freezes of 20 to 40 s on a 1.5M key instance when 500K to 800K keys of cache_menu were flushed, and
// proposes a SCAN loop with COUNT 100 inside the same Lua script. In 8.x-1.11 deleteAll() walks no keys: it SETs a
// timestamp key, entries created before it count as missing, and every entry has a TTL (permanent ones one year,
// LIFETIME_PERM_DEFAULT 31536000), so old entries leave by expiry or eviction.
//
// Simplifications, all this example's: visiting a key costs 40 ns (the KEYS page's laptop figure, taken as linear);
// deleting a key costs 10 us, inside a script or in a DEL from the app; 40% of the keys match the bin's prefix
// (600000 of 1.5M, inside the 500K to 800K of the Drupal report); a round trip between the app and Valkey takes
// 0.2 ms; the SCAN loop in the app sends one SCAN and one DEL per page; a SCAN call visits exactly COUNT keys; no other
// writes happen during the walk; the SET of the timestamp takes 1 us. A read from another client waits for the
// command or script in front of it; past busy-reply-threshold a script makes it fail with BUSY instead.

export type VkscanWalk = 'keys-eval' | 'scan-eval' | 'scan-app' | 'timestamp'
export interface VkscanSetup { walk: VkscanWalk; keys: number; count: number }

/** valkey.io/commands/keys: 1 million keys in 40 ms on an entry level laptop: 40 ns a key. */
export const VKSCAN_VISIT_US = 0.04
/** This example's: cost of deleting one cache entry, in microseconds. */
export const VKSCAN_DEL_US = 10
/** This example's: share of the keys that match the bin's prefix. */
export const VKSCAN_MATCH = 0.4
/** This example's: one round trip between the app and Valkey, in milliseconds. */
export const VKSCAN_RTT_MS = 0.2
/** valkey.conf: busy-reply-threshold 5000 (ms). */
export const VKSCAN_BUSY_MS = 5000
/** Drupal Redis module 8.x-1.11: LIFETIME_PERM_DEFAULT, about one year. */
export const VKSCAN_PERM_TTL_S = 31536000
/** This example's: the SET of the delete-all timestamp, in milliseconds. */
export const VKSCAN_SET_MS = 0.001

const WALKS: VkscanWalk[] = ['keys-eval', 'scan-eval', 'scan-app', 'timestamp']
const r3 = (x: number) => Math.round(x * 1000) / 1000

export function vkscanParams(params: Params): VkscanSetup {
  const w = String(p(params, 'walk', 'keys-eval')) as VkscanWalk
  return {
    walk: WALKS.includes(w) ? w : 'keys-eval',
    keys: Number(p(params, 'keys', 1.5)),
    count: Number(p(params, 'count', 100)),
  }
}

export function vkscanOutcome(s: VkscanSetup) {
  const keys = Math.round(s.keys * 1_000_000)
  const matched = Math.round(keys * VKSCAN_MATCH)
  const visitMs = (keys * VKSCAN_VISIT_US) / 1000
  const delMs = (matched * VKSCAN_DEL_US) / 1000
  const workMs = visitMs + delMs
  const script = s.walk === 'keys-eval' || s.walk === 'scan-eval'
  let blockMs: number
  let calls: number
  let visited: number
  let clearMs: number
  let pages = 0
  if (s.walk === 'timestamp') {
    blockMs = VKSCAN_SET_MS
    calls = 1
    visited = 0
    clearMs = VKSCAN_RTT_MS + VKSCAN_SET_MS
  } else if (script) {
    // One EVAL: the whole walk and every DEL run before any other client is served.
    blockMs = workMs
    calls = 1
    visited = keys
    clearMs = workMs + VKSCAN_RTT_MS
  } else {
    // The loop runs in the app: one SCAN and one DEL per page, each a separate command.
    pages = Math.ceil(keys / s.count)
    const pageScanMs = (s.count * VKSCAN_VISIT_US) / 1000
    const pageDelMs = (s.count * VKSCAN_MATCH * VKSCAN_DEL_US) / 1000
    blockMs = pageScanMs + pageDelMs
    calls = pages * 2
    visited = keys
    clearMs = workMs + calls * VKSCAN_RTT_MS
  }
  blockMs = r3(blockMs)
  const busy = script && blockMs > VKSCAN_BUSY_MS
  const busyMs = busy ? r3(blockMs - VKSCAN_BUSY_MS) : 0
  const waitMs = busy ? VKSCAN_BUSY_MS : blockMs
  const stale = s.walk === 'timestamp' ? matched : 0
  return {
    ...s,
    keysTotal: keys,
    matched,
    visited,
    blockMs,
    calls,
    pages,
    clearMs: r3(clearMs),
    clearS: Math.round(clearMs / 10) / 100,
    script,
    busy,
    busyMs,
    waitMs,
    stale,
    staleTtl: stale ? VKSCAN_PERM_TTL_S : 0,
    perCall: s.walk === 'scan-app' ? s.count : null,
  }
}

const walkName: Record<VkscanWalk, string> = {
  'keys-eval': 'KEYS and DEL in one Lua script',
  'scan-eval': 'a SCAN loop in one Lua script',
  'scan-app': 'a SCAN loop in the app',
  timestamp: 'no walk: a delete-all timestamp',
}

function ms(x: number) {
  if (x >= 100) return `${Math.round(x)} ms`
  if (x >= 1) return `${Math.round(x * 100) / 100} ms`
  if (x >= 0.01) return `${Math.round(x * 1000) / 1000} ms`
  return 'under 0.01 ms'
}

type Step = (ctx: SimContext) => void

function vkscanSteps(s: VkscanSetup): Step[] {
  const o = vkscanOutcome(s)
  const read: Step = (ctx) => {
    ctx.emit({ hops: ['web', 'valkey'], color: COLORS.request, tag: 'HGETALL menu entry', back: true, backColor: COLORS.hit, backTag: 'entry' })
    ctx.emit({ hops: ['valkey', 'entries'], color: COLORS.sync, tag: 'lookup', delay: 0.2 })
    ctx.log('web', 'page requests read cache entries; each read takes microseconds', 'info')
    ctx.log('entries', `${o.keysTotal} keys, ${o.matched} of them in the bin being cleared`, 'info')
  }
  const start: Step = (ctx) => {
    if (s.walk === 'timestamp') {
      ctx.emit({ hops: ['job', 'valkey'], color: COLORS.request, tag: 'SET last delete-all time', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('job', 'deleteAll(): one SET of a timestamp key, no keys walked', 'ok')
      return
    }
    if (o.script) {
      ctx.emit({ hops: ['job', 'valkey'], color: COLORS.request, tag: s.walk === 'keys-eval' ? 'EVAL: KEYS, then DEL each' : `EVAL: SCAN COUNT ${s.count} loop` })
      ctx.emit({ hops: ['valkey', 'entries'], color: COLORS.miss, tag: `walk ${o.visited} keys`, delay: 0.3 })
      ctx.log('valkey', `the script starts: ${walkName[s.walk]}`, 'warn')
      return
    }
    ctx.emit({ hops: ['job', 'valkey'], color: COLORS.request, tag: `SCAN 0 MATCH menu:* COUNT ${s.count}`, back: true, backColor: COLORS.hit, backTag: 'next cursor + keys' })
    ctx.emit({ hops: ['valkey', 'entries'], color: COLORS.sync, tag: `visit ${s.count} keys`, delay: 0.3 })
    ctx.log('job', `SCAN page 1 of about ${o.pages}: ${s.count} keys visited, ${Math.round(s.count * VKSCAN_MATCH)} match`, 'info')
  }
  const during: Step = (ctx) => {
    if (s.walk === 'timestamp') {
      ctx.emit({ hops: ['web', 'valkey'], color: COLORS.request, tag: 'HGETALL menu entry', back: true, backColor: COLORS.miss, backTag: 'older than delete-all: miss' })
      ctx.log('web', 'an entry created before the timestamp is treated as missing and rebuilt', 'info')
      ctx.log('entries', `${o.stale} old entries stay in memory until their TTL or eviction`, 'warn')
      return
    }
    if (o.script) {
      if (o.busy) {
        ctx.emit({ hops: ['web', 'valkey'], color: COLORS.request, tag: 'HGETALL menu entry', back: true, backColor: COLORS.error, backTag: 'BUSY' })
        ctx.log('web', `reads wait ${VKSCAN_BUSY_MS} ms, then get BUSY for ${Math.round(o.busyMs)} ms more`, 'err')
      } else {
        ctx.emit({ hops: ['web', 'valkey'], color: COLORS.request, tag: 'HGETALL menu entry', dropAt: 0.9, dropTag: `waits ${ms(o.blockMs)}` })
        ctx.log('web', `every read waits behind the script: ${ms(o.blockMs)}`, 'err')
      }
      return
    }
    ctx.emit({ hops: ['job', 'valkey'], color: COLORS.request, tag: `DEL ${Math.round(s.count * VKSCAN_MATCH)} keys`, back: true, backColor: COLORS.hit, backTag: 'deleted' })
    ctx.emit({ hops: ['web', 'valkey'], color: COLORS.request, tag: 'HGETALL menu entry', back: true, backColor: COLORS.hit, backTag: 'served between pages', delay: 0.3 })
    ctx.log('web', `reads are served between pages; the longest wait is ${ms(o.blockMs)}`, 'ok')
  }
  const end: Step = (ctx) => {
    if (s.walk === 'timestamp') {
      ctx.emit({ hops: ['valkey', 'entries'], color: COLORS.sync, tag: 'TTL ends: entry expires', delay: 0.1 })
      ctx.log('entries', `stale entries carry a TTL of up to ${VKSCAN_PERM_TTL_S} s; eviction can remove them sooner`, 'info')
      return
    }
    if (o.script) {
      ctx.emit({ hops: ['valkey', 'job'], color: COLORS.hit, tag: `script done: ${ms(o.blockMs)}` })
      ctx.log('valkey', `${o.matched} keys deleted in one blocking script of ${ms(o.blockMs)}`, o.busy ? 'err' : 'warn')
      return
    }
    ctx.emit({ hops: ['job', 'valkey'], color: COLORS.request, tag: 'SCAN <cursor> ...', back: true, backColor: COLORS.hit, backTag: 'cursor 0: done' })
    ctx.log('job', `${o.calls} calls, ${o.clearS} s to clear the bin`, 'ok')
  }
  return [read, start, during, end, () => {}]
}

/** One step of the bin clear per cycle, then a pause before it repeats. */
export function vkscanCycle(round: number, ctx: SimContext) {
  const steps = vkscanSteps(vkscanParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkscanStats(ctx: SimContext): Stat[] {
  const s = vkscanParams(ctx.params)
  const o = vkscanOutcome(s)
  const slow = o.blockMs >= 100
  return [
    { node: 'web', label: 'Worst wait for a read', value: ms(o.waitMs), num: o.waitMs, tone: o.waitMs >= 100 ? 'bad' : 'good' },
    { node: 'web', label: 'Busy error window', value: o.busy ? `${Math.round(o.busyMs)} ms` : '0 ms', num: o.busyMs, tone: o.busy ? 'bad' : 'good', failure: o.busy ? 'Reads get BUSY errors' : undefined },
    { node: 'job', label: 'Calls to Valkey', value: String(o.calls), num: o.calls },
    { node: 'job', label: 'Time to clear the bin', value: o.clearS < 0.01 ? 'under 0.01 s' : `${o.clearS} s`, num: o.clearS, tone: o.clearS > 30 ? 'bad' : 'neutral' },
    { node: 'valkey', label: 'Longest block', value: ms(o.blockMs), num: o.blockMs, tone: slow ? 'bad' : 'good' },
    { node: 'valkey', label: 'Keys visited', value: String(o.visited), num: o.visited },
    { node: 'valkey', label: 'busy-reply-threshold', value: `${VKSCAN_BUSY_MS} ms`, num: VKSCAN_BUSY_MS },
    { node: 'entries', label: 'Keys in the instance', value: String(o.keysTotal), num: o.keysTotal },
    { node: 'entries', label: 'Matching keys', value: String(o.matched), num: o.matched },
    { node: 'entries', label: 'Stale entries left', value: String(o.stale), num: o.stale, tone: o.stale ? 'neutral' : 'good' },
    { node: 'entries', label: 'TTL of a stale entry', value: o.stale ? `up to ${VKSCAN_PERM_TTL_S} s` : 'none left', num: o.staleTtl },
  ]
}

export function vkscanConfig(ctx: SimContext): ConfigFile[] {
  const s = vkscanParams(ctx.params)
  const o = vkscanOutcome(s)
  const how: Record<VkscanWalk, string> = {
    'keys-eval': 'EVAL "local keys = redis.call(\'KEYS\', ARGV[1]) ... DEL" 0 menu:*',
    'scan-eval': `EVAL "repeat SCAN cursor MATCH menu:* COUNT ${s.count}; DEL ... until cursor == 0" 0`,
    'scan-app': `loop in the app: SCAN cursor MATCH menu:* COUNT ${s.count}, then DEL the page`,
    timestamp: 'SET menu:_redis_last_delete_all <now>',
  }
  return [{
    node: 'valkey',
    path: 'valkey.conf',
    text: ['busy-reply-threshold 5000', '# KEYS is in the @dangerous ACL category', 'lazyfree-lazy-user-del yes'].join('\n'),
  }, {
    node: 'job',
    path: 'this example',
    text: [
      `clearing the bin with ${walkName[s.walk]}`,
      how[s.walk],
      `${o.keysTotal} keys in the instance, ${o.matched} match the bin's prefix`,
      'visit 40 ns a key, delete 10 us a key, round trip 0.2 ms',
      `longest block ${ms(o.blockMs)}, ${o.calls} calls, ${o.clearS} s in all`,
    ].join('\n'),
  }]
}
