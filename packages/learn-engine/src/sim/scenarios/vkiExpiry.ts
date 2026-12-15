import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Expiry: lazy on access, active in the background ──
//
// Valkey 9.2.2 source, src/db.c: expireIfNeeded runs on every key lookup; on a primary a logically expired key is
// deleted there and a DEL (UNLINK with lazyfree-lazy-expire yes, the Valkey 8.0+ default) is propagated to replicas
// and the AOF; a replica does not delete it but reports it as expired (KEY_EXPIRED), and waits for the primary's DEL.
// src/expire.c, activeExpireCycle: ACTIVE_EXPIRE_CYCLE_KEYS_PER_LOOP 20, ACTIVE_EXPIRE_CYCLE_FAST_DURATION 1000 us,
// ACTIVE_EXPIRE_CYCLE_SLOW_TIME_PERC 25, ACTIVE_EXPIRE_CYCLE_ACCEPTABLE_STALE 10. With effort e (active-expire-effort,
// 1 to 10, default 1) the loop takes 20 + 5 (e - 1) keys, the stale share it accepts is 10 - (e - 1) percent, the
// slow cycle may use 25 + 2 (e - 1) percent of each 1 / hz period, and a fast cycle lasts 1000 + 250 (e - 1) us and
// does not start again within twice that time. The slow cycle runs from databasesCron hz times a second (hz 10); it
// walks db->expires with a scan cursor (kvstoreScan) and repeats a loop while more than the accepted share of the
// keys it checked were expired, checking the time every 16 loops; on a time-limit exit it counts
// expired_time_cap_reached_count. The fast cycle runs in beforeSleep only when the last slow cycle hit its time
// limit or the running stale estimate (INFO expired_stale_perc) is at or above the accepted share.
//
// The story: a primary holds 10000000 keys with a TTL in db 0; keys expire at a steady rate. Simplifications, all this
// example's: a steady state, with expired keys spread evenly over the scan, so the share of expired keys a loop finds
// equals the share in the table; checking one key costs 0.5 us; an expired key holds 100 bytes; reads, when on, pick
// keys at random among the keys with a TTL, 200000 a second; fast cycles give at most half of the time the slow cycle
// leaves (1 ms every 2 ms); hz 10, one database, no hash field TTLs and no writable replica.

export type VkexpRate = 'steady' | 'busy' | 'flood'
export interface VkexpSetup { rate: VkexpRate; effort: number; reads: boolean }

export const VKEXP_KEYS = 10000000
export const VKEXP_RATE: Record<VkexpRate, number> = { steady: 5000, busy: 40000, flood: 500000 }
export const VKEXP_READS = 200000
export const VKEXP_HZ = 10
/** This example's cost of checking one key, microseconds. */
export const VKEXP_CHECK_US = 0.5
/** This example's memory held by one expired key, bytes. */
export const VKEXP_KEY_BYTES = 100

export function vkexpParams(params: Params): VkexpSetup {
  const r = String(p(params, 'rate', 'steady'))
  const e = Math.round(Number(p(params, 'effort', 1)))
  return {
    rate: (r === 'busy' || r === 'flood' ? r : 'steady') as VkexpRate,
    effort: Number.isFinite(e) ? Math.min(10, Math.max(1, e)) : 1,
    reads: Boolean(p(params, 'reads', false)),
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10
const r2 = (n: number) => Math.round(n * 100) / 100

export function vkexpOutcome(s: VkexpSetup) {
  const e = s.effort - 1
  const expiring = VKEXP_RATE[s.rate]
  const reads = s.reads ? VKEXP_READS : 0
  const perLoop = 20 + 5 * e
  const acceptPct = 10 - e
  const accept = acceptPct / 100
  const slowPct = 25 + 2 * e
  const fastUs = 1000 + 250 * e
  const slowShare = slowPct / 100
  const maxShare = slowShare + (1 - slowShare) / 2
  const slowCap = slowShare * 1e6 / VKEXP_CHECK_US
  const maxCap = maxShare * 1e6 / VKEXP_CHECK_US
  const oneLoop = VKEXP_HZ * perLoop
  let share: number
  let checked: number
  let regime: 'one loop' | 'slow' | 'fast' | 'capped'
  const low = expiring / (reads + oneLoop)
  if (low <= accept) {
    share = low; checked = oneLoop; regime = 'one loop'
  } else {
    const active = expiring - reads * accept
    checked = active / accept
    share = accept
    if (checked <= slowCap) regime = 'slow'
    else if (checked <= maxCap) regime = 'fast'
    else { checked = maxCap; share = expiring / (reads + maxCap); regime = 'capped' }
  }
  const stale = Math.round(share * VKEXP_KEYS)
  const cpuShare = checked * VKEXP_CHECK_US / 1e6
  const slowWorkUs = Math.min(slowShare * 1e6 / VKEXP_HZ, checked / VKEXP_HZ * VKEXP_CHECK_US)
  const fast = regime === 'fast' || regime === 'capped'
  return {
    expiring,
    reads,
    perLoop,
    acceptPct,
    slowPct,
    fastUs,
    stale,
    stalePct: r1(share * 100),
    staleMB: r1(stale * VKEXP_KEY_BYTES / 1e6),
    checked: Math.round(checked),
    cpuPct: r2(cpuShare * 100),
    activeDeletes: Math.round(checked * share),
    lazyDeletes: Math.round(reads * share),
    slowBudgetMs: r1(slowShare * 1000 / VKEXP_HZ),
    pauseMs: r1(slowWorkUs / 1000),
    fast,
    capped: regime === 'capped',
    regime,
    state: regime === 'one loop' ? 'one loop a cycle' : regime === 'slow' ? 'slow cycle repeats' : regime === 'fast' ? 'fast cycles join' : 'time limit every cycle',
  }
}

type Step = (ctx: SimContext) => void

function vkexpSteps(s: VkexpSetup): Step[] {
  const o = vkexpOutcome(s)
  return [
    (ctx) => {
      ctx.emit({ hops: ['app', 'keys'], color: COLORS.request, tag: `SET ... EX`, back: true, backColor: COLORS.hit })
      ctx.log('keys', `${VKEXP_KEYS} keys with a TTL; ${o.expiring} reach their expire time each second`, 'info')
    },
    (ctx) => {
      if (o.reads === 0) {
        ctx.log('app', 'no reads of these keys: nothing expires them on access', 'warn')
        return
      }
      ctx.emit({ hops: ['app', 'keys'], color: COLORS.miss, tag: 'GET: expired, nil', back: true, backColor: COLORS.miss })
      ctx.log('keys', `lazy expiry: ${o.lazyDeletes} reads a second find an expired key and delete it`, 'ok')
    },
    (ctx) => {
      ctx.emit({ hops: ['cycle', 'keys'], color: COLORS.sync, tag: `scan ${o.perLoop} keys` })
      ctx.log('cycle', `slow cycle, hz ${VKEXP_HZ}: ${o.checked} keys checked a second, repeat while over ${o.acceptPct}% expired`, 'info')
      if (o.fast) ctx.log('budget', `fast cycles: up to ${o.fastUs} us each in beforeSleep`, 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['keys', 'replica'], color: COLORS.sync, tag: 'UNLINK (expired)' })
      ctx.log('replica', 'the replica deletes an expired key only when this arrives', 'info')
    },
    (ctx) => {
      ctx.log('keys', `expired_stale_perc ~ ${o.stalePct}: ${o.stale} expired keys hold ${o.staleMB} MB`, o.stalePct > 10 ? 'err' : o.stalePct >= 5 ? 'warn' : 'ok')
      if (o.capped) ctx.log('budget', 'expired_time_cap_reached_count rises every cycle', 'err')
      ctx.log('cycle', `active expiry uses ${o.cpuPct}% of the CPU`, o.cpuPct > 25 ? 'warn' : 'ok')
    },
    () => {},
  ]
}

export function vkexpCycle(round: number, ctx: SimContext) {
  const steps = vkexpSteps(vkexpParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function vkexpStats(ctx: SimContext): Stat[] {
  const s = vkexpParams(ctx.params)
  const o = vkexpOutcome(s)
  return [
    { node: 'app', label: 'Random reads per second', value: `${o.reads}/s`, num: o.reads },
    { node: 'app', label: 'Deleted on access', value: `${o.lazyDeletes}/s`, num: o.lazyDeletes },
    { node: 'keys', label: 'Expired keys in memory', value: String(o.stale), num: o.stale, tone: o.stalePct > 10 ? 'bad' : o.stalePct >= 5 ? 'neutral' : 'good' },
    { node: 'keys', label: 'Stale share of TTL keys', value: `${o.stalePct}%`, num: o.stalePct },
    { node: 'keys', label: 'Memory in expired keys', value: `${o.staleMB} MB`, num: o.staleMB },
    { node: 'keys', label: 'Keys expiring per second', value: `${o.expiring}/s`, num: o.expiring },
    { node: 'cycle', label: 'Keys checked per second', value: `${o.checked}/s`, num: o.checked },
    { node: 'cycle', label: 'Active expiry CPU', value: `${o.cpuPct}%`, num: o.cpuPct, tone: o.cpuPct > 25 ? 'bad' : 'neutral' },
    { node: 'cycle', label: 'Deleted by the cycle', value: `${o.activeDeletes}/s`, num: o.activeDeletes },
    { node: 'cycle', label: 'Accepted stale share', value: `${o.acceptPct}%`, num: o.acceptPct },
    { node: 'cycle', label: 'Keys per loop', value: String(o.perLoop), num: o.perLoop },
    { node: 'budget', label: 'Slow cycle budget', value: `${o.slowBudgetMs} ms of 100 ms`, num: o.slowBudgetMs },
    { node: 'budget', label: 'Longest expire pause', value: `${o.pauseMs} ms`, num: o.pauseMs },
    { node: 'budget', label: 'Fast cycles', value: o.fast ? `on, ${o.fastUs} us each` : 'off', tone: o.fast ? 'bad' : 'neutral' },
    {
      node: 'budget', label: 'Cycle state', value: o.state, tone: o.capped ? 'bad' : 'neutral',
      failure: o.capped ? 'Every cycle stops at its time limit' : undefined,
    },
    { node: 'replica', label: 'Deletes sent to replica', value: `${o.expiring}/s`, num: o.expiring },
  ]
}

export function vkexpConfig(ctx: SimContext): ConfigFile[] {
  const s = vkexpParams(ctx.params)
  const o = vkexpOutcome(s)
  return [
    {
      node: 'cycle',
      path: '/etc/valkey/valkey.conf',
      text: [
        `active-expire-effort ${s.effort}${s.effort === 1 ? '   # the default' : ''}`,
        'hz 10',
        'lazyfree-lazy-expire yes',
      ].join('\n'),
    },
    {
      node: 'keys',
      path: 'valkey-cli INFO (excerpt)',
      text: [
        `expired_stale_perc:${o.stalePct.toFixed(2)}`,
        `db0:keys=${VKEXP_KEYS},expires=${VKEXP_KEYS},...`,
      ].join('\n'),
    },
    {
      node: 'budget',
      path: 'this example',
      text: [
        `effort ${s.effort}: ${o.perLoop} keys a loop, repeat over ${o.acceptPct}% expired`,
        `slow cycle: ${o.slowPct}% of each 100 ms, ${o.slowBudgetMs} ms; fast cycle ${o.fastUs} us`,
        `checked ${o.checked}/s x 0.5 us = ${o.cpuPct}% CPU; ${o.state}`,
        `expired in memory: ${o.stale} keys, ${o.staleMB} MB at 100 bytes each`,
      ].join('\n'),
    },
  ]
}
