import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Noisy neighbours on a shared Valkey server: one tenant's KEYS stalls everyone ──
//
// valkey.io, Diagnosing latency issues: Valkey executes all client commands sequentially; I/O can be processed
// concurrently in the background, but only one command executes at any given moment, so when a request is slow to
// serve all the other clients wait for it; a VERY common source of such latency is KEYS in production, and SCAN is
// the incremental alternative. KEYS (valkey.io): O(N) with N the number of keys in the database; Valkey on an entry
// level laptop scans a 1 million key database in 40 milliseconds; ACL categories @keyspace @read @slow @dangerous.
// SCAN (valkey.io): O(1) for every call, O(N) for a complete iteration; COUNT is a hint for the amount of work per
// call, default 10; MATCH is applied after elements are retrieved; an element may be returned more than once.
// ACL (valkey.io): `+@all -@dangerous` removes every command tagged dangerous, KEYS among them; a denied command is
// rejected with -NOPERM "User <name> has no permissions to run the '<command>' command" (src/acl.c, 8.1 branch).
// valkey.conf (8.1 branch): commandlog-execution-slower-than 10000 microseconds (the slow log threshold, replacing
// slowlog-log-slower-than); lazyfree-lazy-user-del yes, lazy freeing enabled by default from Valkey 8.0.
// Upstash KB "How to List Keys in Redis Safely With SCAN": on stock Redis 8 a KEYS over 1 million keys made another
// client's read wait 82 ms; Upstash Redis rejects KEYS once a database passes about 100,000 keys, with
// "ERR KEYS command is disabled because total number of keys is too large, please use SCAN".
//
// This example: three tenants share one Valkey server and one keyspace (each with its own ACL user and key prefix).
// Once a minute tenant A's job lists its keys with KEYS tenant_a:*, or with a SCAN loop at COUNT 1000 or COUNT 10.
// Tenant B sends 2000 GET a second with a 50 ms client timeout; tenant C sends 500 a second. The provider can
// remove @dangerous commands from every tenant user.
// Simplifications: KEYS costs exactly 40 ms per million keys (the docs' laptop figure; a real server differs), and
// a SCAN call costs the same per key it visits, COUNT keys per call; the server's time to run B's and C's own GETs
// is taken as zero, so a request that arrives while A's command runs waits for the rest of it, and the worst wait
// is the whole command; B's requests arrive evenly, so the ones that time out are those that arrived in the first
// (block - 50) ms; A's SCAN loop pays a 1 ms round trip per call (this example's network); the reply size and the
// time to send KEYS's reply are ignored; SCAN's duplicates and empty pages are not modelled; only one tenant runs
// a slow command; CPU contention from io-threads, forks and other processes is not modelled.

export const KEYS_MS_PER_MILLION = 40
export const SLOW_LOG_US = 10000
export const B_RATE = 2000
export const B_TIMEOUT_MS = 50
export const C_RATE = 500
export const RTT_MS = 1

export type ListMethod = 'keys' | 'scan1000' | 'scan10'
export interface VkNoisySetup { method: ListMethod; keys: number; acl: boolean }

export function vknoisyParams(params: Params): VkNoisySetup {
  const m = String(p(params, 'method', 'keys'))
  return {
    method: m === 'scan1000' || m === 'scan10' ? m : 'keys',
    keys: Number(p(params, 'keys', 2)),
    acl: Boolean(p(params, 'acl', false)),
  }
}

const r4 = (x: number) => Math.round(x * 10000) / 10000
const r2 = (x: number) => Math.round(x * 100) / 100

export function vknoisyOutcome(s: VkNoisySetup) {
  const keyCount = Math.round(s.keys * 1_000_000)
  const denied = s.method === 'keys' && s.acl
  const count = s.method === 'scan1000' ? 1000 : s.method === 'scan10' ? 10 : 0
  // the longest single command A's job runs, in ms of main-thread time
  const blockMs = denied ? 0 : s.method === 'keys' ? r4(KEYS_MS_PER_MILLION * s.keys) : r4((KEYS_MS_PER_MILLION * count) / 1_000_000)
  const calls = denied ? 1 : s.method === 'keys' ? 1 : Math.ceil(keyCount / count)
  const busyMs = denied ? 0 : r2(calls * blockMs)
  const listSec = r2((calls * (RTT_MS + blockMs)) / 1000)
  const bHeld = Math.round((B_RATE * blockMs) / 1000)
  const bTimeouts = blockMs > B_TIMEOUT_MS ? Math.round((B_RATE * (blockMs - B_TIMEOUT_MS)) / 1000) : 0
  const cHeld = Math.round((C_RATE * blockMs) / 1000)
  const slowEntries = blockMs * 1000 > SLOW_LOG_US ? 1 : 0
  const aErrors = denied ? 1 : 0
  return { keyCount, denied, count, blockMs, calls, busyMs, listSec, bWorst: blockMs, bHeld, bTimeouts, cHeld, slowEntries, aErrors }
}

const NOPERM = "-NOPERM User tenant_a has no permissions to run the 'keys' command"
const fmtMs = (x: number) => `${x} ms`

type Step = (ctx: SimContext) => void

function steps(s: VkNoisySetup): Step[] {
  const o = vknoisyOutcome(s)
  return [
    (ctx) => {
      ctx.emit({ hops: ['tenantB', 'valkey'], color: COLORS.request, tag: 'GET', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['tenantC', 'valkey'], color: COLORS.request, tag: 'GET', back: true, backColor: COLORS.hit, delay: 0.3 })
      ctx.emit({ hops: ['tenantA', 'valkey'], color: COLORS.request, tag: 'SET', back: true, backColor: COLORS.hit, delay: 0.6 })
      ctx.log('valkey', `one main thread runs every tenant's commands, one at a time: ${o.keyCount} keys in the shared keyspace`, 'info')
    },
    (ctx) => {
      if (o.denied) {
        ctx.emit({ hops: ['tenantA', 'valkey'], color: COLORS.request, tag: 'KEYS tenant_a:*', back: true, backColor: COLORS.error, backTag: 'NOPERM' })
        ctx.log('tenantA', `${NOPERM}   (the job must switch to SCAN)`, 'err')
      } else if (s.method === 'keys') {
        ctx.emit({ hops: ['tenantA', 'valkey'], color: COLORS.miss, tag: 'KEYS tenant_a:*', back: true, backColor: COLORS.hit, backTag: fmtMs(o.blockMs) })
        ctx.log('valkey', `KEYS walks all ${o.keyCount} keys before it replies: the main thread is busy for ${o.blockMs} ms`, o.blockMs > B_TIMEOUT_MS ? 'err' : 'warn')
      } else {
        for (let i = 0; i < 3; i++) ctx.emit({ hops: ['tenantA', 'valkey'], color: COLORS.request, tag: i === 0 ? `SCAN COUNT ${o.count}` : undefined, back: true, backColor: COLORS.hit, delay: i * 0.35 })
        ctx.log('tenantA', `SCAN cursor MATCH tenant_a:* COUNT ${o.count}: ${o.calls} calls of ${o.blockMs} ms each, ${o.listSec} s to finish`, o.listSec > 60 ? 'warn' : 'ok')
      }
    },
    (ctx) => {
      const late = o.bTimeouts > 0
      ctx.emit({ hops: ['tenantB', 'valkey'], color: COLORS.request, tag: 'GET', back: true, backColor: late ? COLORS.error : COLORS.hit, backTag: late ? 'timed out' : undefined })
      ctx.emit({ hops: ['tenantC', 'valkey'], color: COLORS.request, tag: 'GET', back: true, backColor: o.blockMs > 1 ? COLORS.miss : COLORS.hit, delay: 0.3 })
      if (late) ctx.log('tenantB', `${o.bHeld} GETs waited behind tenant A's command, up to ${o.bWorst} ms; ${o.bTimeouts} passed the 50 ms timeout`, 'err')
      else if (o.bHeld) ctx.log('tenantB', `${o.bHeld} GETs waited behind tenant A's command, up to ${o.bWorst} ms, inside the 50 ms timeout`, 'warn')
      else ctx.log('tenantB', `GETs wait at most ${o.bWorst} ms behind tenant A`, 'ok')
      if (o.cHeld) ctx.log('tenantC', `${o.cHeld} GETs waited up to ${o.bWorst} ms`, 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['ops', 'valkey'], color: COLORS.request, tag: 'SLOWLOG GET', back: true, backColor: COLORS.hit })
      if (o.slowEntries) ctx.log('ops', `slow log: keys tenant_a:*  ${Math.round(o.blockMs * 1000)} us  client tenant_a`, 'warn')
      else ctx.log('ops', 'slow log: no command over 10000 us this minute', 'ok')
      if (o.aErrors) ctx.log('ops', "ACL LOG: reason command, object keys, username tenant_a", 'info')
    },
    () => {},
  ]
}

/** One step per cycle: normal traffic, tenant A's key listing, B and C meanwhile, the provider's logs, then a pause. */
export function vknoisyCycle(round: number, ctx: SimContext) {
  const list = steps(vknoisyParams(ctx.params))
  const i = round % list.length
  list[i](ctx)
  return i === list.length - 1 ? 2 : 1.6
}

export function vknoisyStats(ctx: SimContext): Stat[] {
  const s = vknoisyParams(ctx.params)
  const o = vknoisyOutcome(s)
  return [
    { node: 'tenantB', label: 'Tenant B worst wait', value: fmtMs(o.bWorst), num: o.bWorst, tone: o.bWorst > B_TIMEOUT_MS ? 'bad' : o.bWorst >= 1 ? 'neutral' : 'good' },
    { node: 'tenantB', label: 'Tenant B timeouts', value: String(o.bTimeouts), num: o.bTimeouts, tone: o.bTimeouts ? 'bad' : 'good', failure: o.bTimeouts ? "Tenant B's reads time out behind tenant A" : undefined },
    { node: 'tenantC', label: 'Tenant C GETs held', value: String(o.cHeld), num: o.cHeld, tone: o.cHeld ? 'bad' : 'good' },
    { node: 'tenantA', label: 'Tenant A listing time', value: `${o.listSec} s`, num: o.listSec, tone: o.listSec > 60 ? 'bad' : 'neutral' },
    { node: 'tenantA', label: 'Calls per listing', value: String(o.calls), num: o.calls },
    { node: 'tenantA', label: 'Tenant A NOPERM errors', value: String(o.aErrors), num: o.aErrors, tone: o.aErrors ? 'bad' : 'neutral' },
    { node: 'valkey', label: 'Longest command', value: fmtMs(o.blockMs), num: o.blockMs, tone: o.blockMs > B_TIMEOUT_MS ? 'bad' : 'neutral' },
    { node: 'valkey', label: 'Main thread busy per run', value: fmtMs(o.busyMs), num: o.busyMs },
    { node: 'ops', label: 'Slow log entries', value: String(o.slowEntries), num: o.slowEntries, tone: o.slowEntries ? 'bad' : 'good' },
  ]
}

export function vknoisyConfig(ctx: SimContext): ConfigFile[] {
  const s = vknoisyParams(ctx.params)
  const o = vknoisyOutcome(s)
  const rule = s.acl ? '+@all -@dangerous' : '+@all'
  return [
    {
      node: 'valkey',
      path: 'valkey.conf',
      text: [
        'commandlog-execution-slower-than 10000   # the default, in microseconds',
        'commandlog-slow-execution-max-len 128    # the default',
        'lazyfree-lazy-user-del yes               # the default since Valkey 8.0',
        `# keys in the shared keyspace: ${o.keyCount}`,
      ].join('\n'),
    },
    {
      node: 'ops',
      path: 'users.acl',
      text: ['tenant_a', 'tenant_b', 'tenant_c'].map((u) => `user ${u} on #<sha256> ~${u}:* ${rule}`).join('\n'),
    },
    {
      node: 'tenantA',
      path: "tenant A's job, once a minute",
      text: s.method === 'keys'
        ? 'KEYS tenant_a:*'
        : `cursor = 0\ndo: SCAN cursor MATCH tenant_a:* COUNT ${o.count}\nuntil the cursor is 0 again   (${o.calls} calls)`,
    },
  ]
}
