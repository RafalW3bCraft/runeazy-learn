import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── The main key table grows by incremental rehashing ──
//
// Valkey 9.2.2 source, src/hashtable.c (the hash table that replaced dict for the keyspace in Valkey 8.1): buckets of
// 64 bytes, one cache line, with 7 entry slots on 64-bit systems and a child bucket chained from the last slot when a
// bucket is full. A table expands when an insert would take it past MAX_FILL_PERCENT_SOFT 100% of its slots
// (MAX_FILL_PERCENT_HARD 500% while a fork child runs); the new size is ceil(n * 5 / 32) buckets rounded up to a power
// of two. resize() allocates the whole new table at once and starts incremental rehashing: rehashStep moves one bucket
// chain from table 0 to table 1. findBucket calls rehashStepOnReadIfNeeded, so every lookup, insert or delete does one
// step under HASHTABLE_RESIZE_ALLOW; under HASHTABLE_RESIZE_AVOID only inserts and deletes do one
// (rehashStepOnWriteIfNeeded) and hashtableRehashMicroseconds does nothing. The old table is freed when its last bucket
// has moved; the 9.2.2 source also releases its pages to the OS 16 pages at a time while the rehash runs.
// src/server.c: updateDictResizePolicy sets AVOID while a child process (BGSAVE, AOF rewrite) runs; databasesCron
// rehashes only when no child is active, for 1000000 / hz / 100 microseconds per call (1 ms per call at hz 10, 1% of
// the time); hashtableResizeAllowed refuses an expand that would take used memory past maxmemory unless the fill is
// already at the hard limit. src/kvstore.c: the rehashing overhead counter (INFO mem_overhead_db_hashtable_rehashing)
// holds the old table's bucket bytes from the start of a rehash to its end; in cluster mode each hash slot has its own
// table. valkey.conf 9.2.2: activerehashing yes, hz 10.
//
// The story: a standalone primary holds exactly 7340032 keys in db 0, the capacity of 2^20 buckets of 7 slots. One
// more SET makes the table expand to 2^21 buckets. Simplifications, all this example's: every command touches the key
// table once (one rehash step), 20% of commands are writes; one bucket step costs 0.25 us, so the cron's 1 ms moves
// 4000 buckets; the expires table, child buckets and the 16-page release are left out; the BGSAVE starts right after
// the resize began and lasts 60 s.

export type VkdictTraffic = 'busy' | 'quiet' | 'idle'
export interface VkdictSetup { traffic: VkdictTraffic; active: boolean; save: boolean }

export const VKDICT_KEYS = 7340032
export const VKDICT_OLD_BUCKETS = 1048576
export const VKDICT_NEW_BUCKETS = 2097152
export const VKDICT_RATE: Record<VkdictTraffic, number> = { busy: 20000, quiet: 200, idle: 0 }
export const VKDICT_WRITE_SHARE = 0.2
/** This example's cost of one bucket step, microseconds. */
export const VKDICT_STEP_US = 0.25
/** Cron budget at hz 10: 1000000 / 10 / 100 = 1000 us per call, 10 calls a second. */
export const VKDICT_CRON_US = 1000
export const VKDICT_CRON_PER_SECOND = 10 * VKDICT_CRON_US / VKDICT_STEP_US
export const VKDICT_SAVE_SECONDS = 60
const BUCKET_BYTES = 64
const SLOTS = 7

export function vkdictParams(params: Params): VkdictSetup {
  const t = String(p(params, 'traffic', 'busy'))
  return {
    traffic: (t === 'quiet' || t === 'idle' ? t : 'busy') as VkdictTraffic,
    active: Boolean(p(params, 'active', true)),
    save: Boolean(p(params, 'save', false)),
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function vkdictOutcome(s: VkdictSetup) {
  const commands = VKDICT_RATE[s.traffic]
  const writes = commands * VKDICT_WRITE_SHARE
  const cron = s.active ? VKDICT_CRON_PER_SECOND : 0
  const normalRate = commands + cron
  const saveRate = writes // AVOID: no cron, no steps on reads
  const B = VKDICT_OLD_BUCKETS
  let seconds: number | null
  let movedInSave = 0
  if (s.save) {
    movedInSave = Math.min(B, saveRate * VKDICT_SAVE_SECONDS)
    if (movedInSave >= B) seconds = B / saveRate
    else seconds = normalRate > 0 ? VKDICT_SAVE_SECONDS + (B - movedInSave) / normalRate : null
  } else {
    seconds = normalRate > 0 ? B / normalRate : null
  }
  const pauseUs = s.active && (seconds === null || !s.save || seconds > VKDICT_SAVE_SECONDS) ? VKDICT_CRON_US : VKDICT_STEP_US
  const oldMiB = VKDICT_OLD_BUCKETS * BUCKET_BYTES / 1048576
  const newMiB = VKDICT_NEW_BUCKETS * BUCKET_BYTES / 1048576
  return {
    keys: VKDICT_KEYS + 1,
    commands,
    writes,
    commandSteps: s.save ? writes : commands,
    cronSteps: s.save ? 0 : cron,
    oldBuckets: B,
    newBuckets: VKDICT_NEW_BUCKETS,
    oldMiB,
    newMiB,
    overheadBytes: VKDICT_OLD_BUCKETS * BUCKET_BYTES,
    fillAfter: r1(100 * (VKDICT_KEYS + 1) / (VKDICT_NEW_BUCKETS * SLOTS)),
    seconds: seconds === null ? null : r1(seconds),
    finish: seconds === null ? 'never' : `${r1(seconds)} s`,
    pauseUs,
    oneShotMs: r1(B * VKDICT_STEP_US / 1000),
    movedInSave,
    duringSave: s.save ? 'writes only, no cron' : 'no save running',
    cronBudget: !s.active ? 'off: activerehashing no' : s.save ? 'skipped while the child runs' : '1 ms every 100 ms',
  }
}

type Step = (ctx: SimContext) => void

function vkdictSteps(s: VkdictSetup): Step[] {
  const o = vkdictOutcome(s)
  return [
    (ctx) => {
      ctx.emit({ hops: ['app', 'old'], color: COLORS.request, tag: `SET key:${o.keys}`, back: true, backColor: COLORS.hit })
      ctx.log('old', `${VKDICT_KEYS} keys fill ${o.oldBuckets} buckets x 7 slots: 100%, so this insert expands the table`, 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['old', 'new'], color: COLORS.sync, tag: `new table ${o.newMiB} MiB` })
      ctx.log('new', `${o.newBuckets} buckets allocated at once (${o.newMiB} MiB); rehash_idx = 0`, 'info')
      ctx.log('old', `mem_overhead_db_hashtable_rehashing:${o.overheadBytes} (the old ${o.oldMiB} MiB)`, 'warn')
      if (s.save) ctx.log('child', 'BGSAVE forks a child: resize policy AVOID until it exits', 'warn')
    },
    (ctx) => {
      if (o.commands === 0) {
        ctx.log('app', 'no commands arrive: no rehash steps from commands', 'info')
        return
      }
      ctx.emit({ hops: ['app', 'old', 'new'], color: COLORS.request, tag: s.save ? 'SET: 1 bucket moved' : 'GET: 1 bucket moved' })
      ctx.emit({ hops: ['app', 'new'], color: COLORS.hit, tag: 'lookup: both tables', delay: 0.4 })
      ctx.log('old', s.save
        ? `during the save only writes move a bucket: ${o.writes} steps/s`
        : `each command moves one bucket chain: ${o.commands} steps/s`, 'info')
    },
    (ctx) => {
      if (s.active && !s.save) {
        ctx.emit({ hops: ['cron', 'old', 'new'], color: COLORS.sync, tag: '1 ms of buckets' })
        ctx.log('cron', `databasesCron: 1 ms every 100 ms at hz 10, ${VKDICT_CRON_PER_SECOND} buckets/s here`, 'ok')
      } else if (s.save) {
        ctx.emit({ hops: ['child', 'old'], color: COLORS.miss, tag: 'shares the pages' })
        ctx.log('cron', 'a child process is active: databasesCron skips rehashing', 'warn')
      } else {
        ctx.log('cron', 'activerehashing no: the cron never rehashes', o.commands < 1000 ? 'warn' : 'info')
      }
    },
    (ctx) => {
      if (o.seconds === null) {
        ctx.log('old', 'nothing moves buckets: both tables stay allocated indefinitely', 'err')
        return
      }
      ctx.emit({ hops: ['old', 'new'], color: COLORS.hit, tag: 'old table freed' })
      if (s.save) ctx.log('child', `${o.movedInSave} buckets moved during the ${VKDICT_SAVE_SECONDS} s save`, 'info')
      ctx.log('new', `t=${o.seconds} s  last bucket moved: old table freed, fill ${o.fillAfter}%`, o.seconds > 600 ? 'warn' : 'ok')
    },
    () => {},
  ]
}

export function vkdictCycle(round: number, ctx: SimContext) {
  const steps = vkdictSteps(vkdictParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function vkdictStats(ctx: SimContext): Stat[] {
  const s = vkdictParams(ctx.params)
  const o = vkdictOutcome(s)
  return [
    { node: 'app', label: 'Commands per second', value: `${o.commands}/s`, num: o.commands },
    { node: 'old', label: 'Buckets to move', value: String(o.oldBuckets), num: o.oldBuckets },
    { node: 'old', label: 'Steps from commands', value: `${o.commandSteps}/s`, num: o.commandSteps },
    { node: 'old', label: 'Rehashing overhead', value: `${o.oldMiB} MiB`, num: o.oldMiB },
    { node: 'old', label: 'One-shot resize would take', value: `${o.oneShotMs} ms`, num: o.oneShotMs },
    { node: 'new', label: 'New table allocated', value: `${o.newMiB} MiB`, num: o.newMiB },
    { node: 'new', label: 'Fill after the rehash', value: `${o.fillAfter}%`, num: o.fillAfter },
    {
      node: 'new', label: 'Rehash finishes after', value: o.finish, num: o.seconds ?? undefined,
      tone: o.seconds === null || o.seconds > 600 ? 'bad' : 'good',
      failure: o.seconds === null ? 'Both tables stay allocated: nothing rehashes' : undefined,
    },
    { node: 'cron', label: 'Cron steps per second', value: `${o.cronSteps}/s`, num: o.cronSteps },
    { node: 'cron', label: 'Longest rehash pause', value: `${o.pauseUs} µs`, num: o.pauseUs },
    { node: 'cron', label: 'Cron budget', value: o.cronBudget },
    { node: 'child', label: 'Rehash during the save', value: o.duringSave, tone: s.save ? 'bad' : 'neutral' },
    { node: 'child', label: 'Buckets moved in the save', value: String(o.movedInSave), num: o.movedInSave },
  ]
}

export function vkdictConfig(ctx: SimContext): ConfigFile[] {
  const s = vkdictParams(ctx.params)
  const o = vkdictOutcome(s)
  return [
    {
      node: 'cron',
      path: '/etc/valkey/valkey.conf',
      text: [
        `activerehashing ${s.active ? 'yes' : 'no'}${s.active ? '   # the default' : ''}`,
        'hz 10',
        'save 3600 1 300 100 60 10000',
      ].join('\n'),
    },
    {
      node: 'old',
      path: 'valkey-cli INFO memory (excerpt)',
      text: `mem_overhead_db_hashtable_rehashing:${o.overheadBytes}`,
    },
    {
      node: 'new',
      path: 'this example',
      text: [
        `old: ${o.oldBuckets} buckets x 64 B = ${o.oldMiB} MiB, new: ${o.newBuckets} x 64 B = ${o.newMiB} MiB`,
        `steps: ${o.commandSteps}/s from commands + ${o.cronSteps}/s from the cron`,
        s.save ? `save: ${VKDICT_SAVE_SECONDS} s, writes only, ${o.movedInSave} buckets moved` : 'no save running',
        `done after: ${o.finish}; all at once would be ${o.oneShotMs} ms`,
      ].join('\n'),
    },
  ]
}
