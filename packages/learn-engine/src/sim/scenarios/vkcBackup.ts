import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Backups of a managed Valkey service: dump schedule, copy-on-write headroom and what a restore loses ──
//
// Aiven docs, Memory management and persistence in Aiven for Valkey: maxmemory is set to 70% of the available RAM
// minus management overhead (plus 5% for the replication backlog on multi-node services, not used here), and the
// overhead is 350 MiB. The rest is kept below 100% for operations that need memory: the state is persisted to
// disk every 10 minutes by default, and the process forks for it. Pages are shared after the fork; every change
// in the parent makes them diverge. Aiven's own example: a dump that takes 4 minutes while 5 MB a second is
// written adds about 1.2 GB. If that needs swap, the child slows down, the node may become unresponsive and need
// replacement; about 5 MB a second is manageable, about 50 MB a second is likely to fail.
// Aiven advanced parameters: valkey_persistence rdb writes RDB dumps for backups on the backup schedule and, if
// frequent_snapshots (default true) is on, every 10 minutes so the service can recover recent data after a
// restart; with off no dumps are written, backups and service forks are unavailable, and all data is lost if the
// service restarts or is powered off. frequent_snapshots false: dumps only when a backup is created.
// Aiven docs, Aiven for Valkey service backups: backups go to object storage in the service's region; the backup
// frequency is 12 hours, 24 hours once backup_hour is set. High availability in Aiven for Valkey: a lost node is
// replaced and the new node restores from the latest backup; writes made after the last backup are lost.
// Valkey FAQ and persistence topic: BGSAVE forks a child that writes dump.rdb; parent and child share pages until
// one of them changes a page (copy-on-write). Valkey 8.1 rdb.c / childinfo.c log the lines used below.
//
// The story: one single-node service (no standby) on this example's 8 GB node. Simplifications, all this
// example's: 1 GB counted as 1024 MB and Aiven's 350 MiB as 350 MB; the cache is full, at maxmemory; a dump of the
// whole dataset takes 4 minutes; every megabyte written during a dump copies one megabyte (real copy-on-write works
// on whole pages, so small scattered writes copy more), capped at the dataset size; writes overwrite existing keys,
// so the dataset does not grow; when the copies do not fit in the memory left, the node swaps, is replaced, and
// restores from the last backup, which is then up to a full backup interval old; losses are worst cases, a failure
// just before the next dump or backup; the restore time is not modelled (Aiven: minutes to hours, by backup size,
// bandwidth and disk IOPS).

export interface VkbackupSetup { rate: number; persist: string; failure: string }

/** This example's node, in MB. */
export const VKBACKUP_RAM = 8192
/** Aiven's management overhead, 350 MiB, counted as 350 MB. */
export const VKBACKUP_OVERHEAD = 350
/** maxmemory share of usable memory on Aiven for Valkey. */
export const VKBACKUP_MAXMEMORY_PCT = 70
/** This example's: seconds for the child to write the whole dataset (Aiven's example uses 4 minutes too). */
export const VKBACKUP_DUMP_S = 240
/** frequent_snapshots: a local dump every 10 minutes. */
export const VKBACKUP_FREQUENT_MIN = 10
/** Backup interval without backup_hour: 12 hours. */
export const VKBACKUP_BACKUP_MIN = 720

export const VKBACKUP_PERSIST: Record<string, string> = {
  frequent: 'rdb, frequent_snapshots on',
  backups: 'rdb, frequent_snapshots off',
  off: 'valkey_persistence off',
}

export function vkbackupParams(params: Params): VkbackupSetup {
  return {
    rate: Number(p(params, 'rate', 5)),
    persist: String(p(params, 'persist', 'frequent')),
    failure: String(p(params, 'failure', 'crash')),
  }
}

export function vkbackupOutcome(s: VkbackupSetup) {
  const usable = VKBACKUP_RAM - VKBACKUP_OVERHEAD
  const maxmemory = Math.round((usable * VKBACKUP_MAXMEMORY_PCT) / 100)
  const data = maxmemory
  const free = usable - data
  const dumps = s.persist !== 'off'
  const cow = dumps ? Math.min(s.rate * VKBACKUP_DUMP_S, data) : 0
  const swapping = cow > free
  const left = free - cow
  /** What actually happens: a swapping dump takes the node down before the chosen failure does. */
  const event = !dumps ? s.failure : swapping ? 'swap' : s.failure
  const dumpEvery = s.persist === 'frequent' ? VKBACKUP_FREQUENT_MIN : s.persist === 'backups' ? VKBACKUP_BACKUP_MIN : null
  const backupEvery = dumps ? VKBACKUP_BACKUP_MIN : null
  let restoredFrom: string
  let lostMin: number | null
  if (!dumps) {
    restoredFrom = 'nothing: starts empty'
    lostMin = null
  } else if (event === 'crash') {
    restoredFrom = 'local dump.rdb'
    lostMin = dumpEvery
  } else {
    restoredFrom = 'latest backup'
    lostMin = backupEvery
  }
  return {
    usable,
    maxmemory,
    data,
    free,
    cow,
    left,
    swapping,
    event,
    dumpEvery,
    backupEvery,
    restoredFrom,
    lostMin,
    lost: lostMin === null ? 'everything' : `${lostMin} min`,
    replaced: event !== 'crash',
  }
}

type Step = (ctx: SimContext) => void

function vkbackupSteps(s: VkbackupSetup): Step[] {
  const o = vkbackupOutcome(s)
  const traffic: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: `SET, ${s.rate} MB/s`, back: true, backColor: COLORS.hit })
    ctx.log('valkey', `used_memory ${o.data} MB = maxmemory (70% of ${o.usable} MB); ${o.free} MB left for everything else`, 'info')
    ctx.log('app', `writing ${s.rate} MB a second, overwriting existing keys`, 'info')
  }
  const dump: Step = (ctx) => {
    if (!o.dumpEvery) {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'SET', back: true, backColor: COLORS.hit })
      ctx.log('valkey', 'valkey_persistence off: no RDB dump, no fork, no backup', 'warn')
      return
    }
    ctx.emit({ hops: ['valkey', 'child'], color: COLORS.sync, tag: 'fork() for BGSAVE' })
    ctx.emit({ hops: ['child', 'disk'], color: COLORS.sync, tag: 'temp RDB, 4 min', delay: 0.5 })
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: `SET, copies pages`, back: true, backColor: o.swapping ? COLORS.miss : COLORS.hit, delay: 0.3 })
    ctx.log('valkey', `Background saving started by pid 4242 (every ${o.dumpEvery === VKBACKUP_FREQUENT_MIN ? '10 min' : '12 h, with the backup'})`, 'info')
    ctx.log('child', `copy-on-write: ${s.rate} MB/s x ${VKBACKUP_DUMP_S} s = ${o.cow} MB of ${o.free} MB left`, o.swapping ? 'err' : 'info')
  }
  const finish: Step = (ctx) => {
    if (!o.dumpEvery) {
      ctx.log('valkey', 'no dump.rdb on disk and nothing in object storage', 'warn')
      return
    }
    if (o.swapping) {
      ctx.emit({ hops: ['child', 'disk'], color: COLORS.miss, tag: 'swapping, slowed', dropAt: 1, dropTag: 'stalled' })
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'GET', dropAt: 1, dropTag: 'no answer', delay: 0.4 })
      ctx.log('child', `needs ${o.cow} MB of copies, ${o.free} MB fit: pages go to swap, the dump slows down`, 'err')
      ctx.log('valkey', 'node unresponsive: Aiven schedules a replacement node', 'err')
      return
    }
    ctx.emit({ hops: ['child', 'disk'], color: COLORS.hit, tag: 'rename to dump.rdb' })
    if (o.dumpEvery === VKBACKUP_BACKUP_MIN) ctx.emit({ hops: ['disk', 'store'], color: COLORS.sync, tag: 'backup upload', delay: 0.4 })
    ctx.log('child', `Fork CoW for RDB: current ${o.cow} MB, peak ${o.cow} MB`, 'info')
    ctx.log('valkey', 'Background saving terminated with success', 'ok')
  }
  const backup: Step = (ctx) => {
    if (!o.backupEvery) return
    ctx.emit({ hops: ['disk', 'store'], color: COLORS.sync, tag: 'backup, every 12 h' })
    ctx.log('store', 'encrypted backup stored in the region\'s object storage', 'ok')
  }
  const fail: Step = (ctx) => {
    if (o.event === 'crash') {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'SET', dropAt: 1, dropTag: 'process crashed' })
      ctx.log('valkey', 'Valkey process crashed; Aiven restarts it on the same node', 'err')
    } else if (o.event === 'node') {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'SET', dropAt: 1, dropTag: 'node lost' })
      ctx.log('valkey', 'node lost with its disk; a new node is created', 'err')
    } else {
      ctx.log('valkey', 'replacement node created after the swapping dump', 'err')
    }
  }
  const restore: Step = (ctx) => {
    if (o.lostMin === null) {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'GET', back: true, backColor: COLORS.miss, backTag: 'nil: empty' })
      ctx.log('valkey', 'started with no data: every key is gone', 'err')
      return
    }
    if (o.event === 'crash') ctx.emit({ hops: ['disk', 'valkey'], color: COLORS.sync, tag: 'load dump.rdb' })
    else ctx.emit({ hops: ['store', 'valkey'], color: COLORS.sync, tag: 'restore latest backup' })
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'GET', back: true, backColor: COLORS.error, backTag: '-LOADING', delay: 0.3 })
    ctx.log('valkey', `Loading RDB from ${o.restoredFrom}`, 'info')
    ctx.log('valkey', 'Done loading RDB', 'ok')
    ctx.log('app', `writes from the last ${o.lost} before the failure are gone (worst case)`, o.lostMin > VKBACKUP_FREQUENT_MIN ? 'err' : 'warn')
  }
  return [traffic, dump, finish, backup, fail, restore, () => {}]
}

/** One step of the dump, the failure and the restore per cycle, then a pause before it repeats. */
export function vkbackupCycle(round: number, ctx: SimContext) {
  const steps = vkbackupSteps(vkbackupParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function vkbackupStats(ctx: SimContext): Stat[] {
  const s = vkbackupParams(ctx.params)
  const o = vkbackupOutcome(s)
  return [
    o.lostMin === null
      ? { node: 'app', label: 'Writes lost, worst case', value: 'everything', tone: 'bad' }
      : { node: 'app', label: 'Writes lost, worst case', value: o.lost, num: o.lostMin, tone: o.lostMin > VKBACKUP_FREQUENT_MIN ? 'bad' : 'neutral' },
    { node: 'app', label: 'Write rate', value: `${s.rate} MB/s`, num: s.rate },
    { node: 'valkey', label: 'Copy-on-write in a dump', value: `${o.cow} MB`, num: o.cow, tone: o.swapping ? 'bad' : 'neutral' },
    o.swapping
      ? { node: 'valkey', label: 'Memory left in a dump', value: 'none: swapping', num: 0, tone: 'bad', failure: 'Dump swaps: node replaced' }
      : { node: 'valkey', label: 'Memory left in a dump', value: `${o.left} MB`, num: o.left, tone: 'good' },
    { node: 'valkey', label: 'Maxmemory', value: `${o.maxmemory} MB`, num: o.maxmemory },
    { node: 'child', label: 'Dump every', value: o.dumpEvery === null ? 'never' : o.dumpEvery === VKBACKUP_FREQUENT_MIN ? '10 min' : '12 h', tone: o.dumpEvery === null ? 'bad' : 'neutral' },
    { node: 'disk', label: 'Restored from', value: o.restoredFrom, tone: o.lostMin === null ? 'bad' : o.event === 'crash' ? 'good' : 'neutral' },
    { node: 'store', label: 'Backup every', value: o.backupEvery === null ? 'none' : '12 h', tone: o.backupEvery === null ? 'bad' : 'neutral' },
  ]
}

export function vkbackupConfig(ctx: SimContext): ConfigFile[] {
  const s = vkbackupParams(ctx.params)
  const o = vkbackupOutcome(s)
  const userConfig = s.persist === 'off'
    ? '{ "valkey_persistence": "off" }'
    : `{ "valkey_persistence": "rdb", "frequent_snapshots": ${s.persist === 'frequent'} }`
  return [
    { node: 'valkey', path: 'avn service update --user-config', text: `${userConfig}\n# backup_hour not set: a backup every 12 hours` },
    {
      node: 'child',
      path: 'this example',
      text: [
        `node ${VKBACKUP_RAM} MB - overhead ${VKBACKUP_OVERHEAD} MB = ${o.usable} MB usable`,
        `maxmemory 70% = ${o.maxmemory} MB, full; ${o.free} MB left`,
        o.cow ? `copy-on-write ${s.rate} MB/s x ${VKBACKUP_DUMP_S} s = ${o.cow} MB` : 'no dump, no fork, no copy-on-write',
        o.swapping ? 'does not fit: swap, node replaced, restored from backup' : `after the failure: ${o.restoredFrom}, ${o.lost} lost`,
      ].join('\n'),
    },
  ]
}
