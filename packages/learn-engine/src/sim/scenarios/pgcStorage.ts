import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A replication slot nobody reads, and storage that grows ──
//
// PostgreSQL 19 docs, 26.2.6 Replication Slots: slots make the primary keep WAL until every consumer has received
// it, even when no consumer is connected, and can retain so many WAL segments that they fill the space for pg_wal.
// 19.6.1 max_slot_wal_keep_size: -1 (the default) lets slots retain unlimited WAL; otherwise a slot whose restart_lsn
// falls behind the current LSN by more than the size may lose WAL it needs. 53.20 pg_replication_slots: wal_status is
// reserved (within max_wal_size), extended (beyond it, still kept), unreserved (to be removed at the next checkpoint)
// or lost (the slot is no longer usable). REL_19_STABLE slot.c logs "invalidating obsolete replication slot" with the
// hint to increase max_slot_wal_keep_size; xlog.c KeepLogSeg caps the WAL kept for slots at that size.
// 27.6.2 Disk Full Failure: if the disk holding WAL fills, a database server panic and shutdown might occur; xlog.c
// raises PANIC when a WAL write fails.
// Amazon RDS User Guide: an RDS for PostgreSQL logical slot that nobody reads can quickly fill the instance's storage.
// Storage autoscaling starts a modification when free space is at most 10% of allocated storage for at least five
// minutes, once storage optimization of the previous modification has completed and fewer than four modifications
// happened in 24 hours. It adds the greatest of 10 GiB, 10% of allocated storage and the growth predicted for the next
// 7 hours, never past the maximum storage threshold, and allocated storage can never be reduced. storage-full is the
// critical status of an instance that reached its allocation. RDS for PostgreSQL 16 and later sets max_wal_size to
// 6 GB for 100 GB or more of allocated storage.
// This example's numbers, not AWS's or PostgreSQL's: 200 GiB allocated, 160 GiB of tables and indexes that do not
// grow, 2 GiB of WAL an hour held back by the stopped consumer's slot, a 300 GiB maximum storage threshold and 6 hours
// of storage optimization after each modification (AWS says it is usually short and can take beyond 24 hours).
// Simplifications: only the WAL the slot holds is counted (not the max_wal_size of WAL PostgreSQL keeps anyway);
// increments are rounded up to whole GiB and a modification takes effect at once; an increment that would pass the
// threshold is cut to it; checkpoints are treated as instant, so a slot is lost the moment it passes the limit and
// "unreserved" is not shown; and once the volume is full the server is shown down until someone acts.

export interface StorageSetup { hours: number; autoscale: boolean; cap: number }

export const STORAGE_ALLOC = 200
export const STORAGE_DATA = 160
export const STORAGE_RATE = 2
export const STORAGE_MAX = 300
export const STORAGE_OPT_H = 6
/** RDS for PostgreSQL 16+ max_wal_size with 100 GB or more allocated. */
export const STORAGE_MAX_WAL = 6
const LOW_H = 5 / 60

export function pgstorageParams(params: Params): StorageSetup {
  return {
    hours: Number(p(params, 'hours', 12)),
    autoscale: Boolean(p(params, 'autoscale', false)),
    cap: Number(p(params, 'cap', '-1')),
  }
}

export interface ScaleEvent { at: number; from: number; to: number }

/** Autoscaling events, when the volume fills and when the slot is lost, over the whole run. */
export function pgstorageTimeline(s: Pick<StorageSetup, 'autoscale' | 'cap'>) {
  const lostAt = s.cap >= 0 ? s.cap / STORAGE_RATE : Infinity
  const events: ScaleEvent[] = []
  let alloc = STORAGE_ALLOC
  let optEnd = -Infinity
  let fullAt = Infinity
  for (let guard = 0; guard < 40; guard++) {
    const fullT = (alloc - STORAGE_DATA) / STORAGE_RATE
    let scaleT = Infinity
    if (s.autoscale && alloc < STORAGE_MAX) {
      // free <= 10% of allocated, i.e. used >= 90%, for five minutes
      const low = ((alloc * 9) / 10 - STORAGE_DATA) / STORAGE_RATE
      let at = Math.max(low + LOW_H, optEnd)
      const recent = events.filter((e) => e.at > at - 24)
      if (recent.length >= 4) at = recent[recent.length - 4].at + 24
      scaleT = at
    }
    if (lostAt <= Math.min(fullT, scaleT)) break
    if (fullT <= scaleT) { fullAt = fullT; break }
    const used = STORAGE_DATA + STORAGE_RATE * scaleT
    const predicted = Math.max(0, used + 7 * STORAGE_RATE - alloc)
    const inc = Math.max(10, Math.ceil(alloc / 10), Math.ceil(predicted))
    const to = Math.min(alloc + inc, STORAGE_MAX)
    events.push({ at: scaleT, from: alloc, to })
    alloc = to
    optEnd = scaleT + STORAGE_OPT_H
  }
  return { events, fullAt, lostAt: lostAt < fullAt ? lostAt : Infinity }
}

export type WalStatus = 'reserved' | 'extended' | 'lost'
const r1 = (n: number) => Math.round(n * 10) / 10

export function pgstorageOutcome(s: StorageSetup) {
  const t = pgstorageTimeline(s)
  const h = s.hours
  const full = h >= t.fullAt
  const lost = h >= t.lostAt
  const done = t.events.filter((e) => e.at <= h)
  const allocated = done.length ? done[done.length - 1].to : STORAGE_ALLOC
  const retained = lost ? 0 : STORAGE_RATE * Math.min(h, t.fullAt)
  const free = r1(allocated - STORAGE_DATA - retained)
  const walStatus: WalStatus = lost ? 'lost' : retained > STORAGE_MAX_WAL ? 'extended' : 'reserved'
  const hoursToFull = Number.isFinite(t.fullAt) ? r1(Math.max(0, t.fullAt - h)) : null
  const safeWal = s.cap >= 0 && !lost ? r1(s.cap - retained) : null
  return {
    allocated, retained, free, walStatus, hoursToFull, safeWal, full, lost,
    scaled: done.length, events: t.events, fullAt: t.fullAt, lostAt: t.lostAt,
    status: full ? 'storage-full' : 'available',
  }
}

type Step = (ctx: SimContext) => void
const gib = (n: number) => `${n} GiB`

function pgstorageSteps(s: StorageSetup): Step[] {
  const o = pgstorageOutcome(s)
  const write: Step = (ctx) => {
    if (o.full) {
      ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'INSERT', dropAt: 1, dropTag: 'server down' })
      ctx.log('primary', 'PANIC:  could not write to log file "000000010000003A00000071" at offset 0, length 8192: No space left on device', 'err')
      return
    }
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'INSERT', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['primary', 'storage'], color: COLORS.sync, tag: 'WAL 16 MB', delay: 0.5 })
    ctx.log('app', `${STORAGE_RATE} GiB of WAL an hour from normal writes`, 'info')
  }
  const slot: Step = (ctx) => {
    if (o.lost) {
      ctx.log('primary', 'LOG:  invalidating obsolete replication slot "cdc_orders"', 'warn')
      ctx.log('primary', 'HINT:  You might need to increase "max_slot_wal_keep_size".', 'info')
      ctx.log('consumer', 'slot cdc_orders: wal_status lost; the consumer needs a new initial copy', 'err')
      return
    }
    ctx.emit({ hops: ['primary', 'consumer'], color: COLORS.sync, tag: 'changes', dropAt: 1, dropTag: 'not read' })
    ctx.log('consumer', `consumer stopped ${s.hours} h ago; slot cdc_orders holds ${gib(o.retained)} of WAL (${o.walStatus})`, o.walStatus === 'reserved' ? 'info' : 'warn')
  }
  const scale: Step = (ctx) => {
    const done = o.events.filter((e) => e.at <= s.hours)
    if (!s.autoscale) {
      ctx.log('autoscaler', `storage autoscaling off: allocated storage stays ${gib(STORAGE_ALLOC)}`, 'info')
      return
    }
    if (!done.length) {
      ctx.emit({ hops: ['autoscaler', 'storage'], color: COLORS.request, tag: 'FreeStorageSpace', back: true, backColor: COLORS.hit, backTag: gib(o.free) })
      ctx.log('autoscaler', `free ${gib(o.free)} is above 10% of ${gib(o.allocated)}: no change`, 'info')
      return
    }
    const last = done[done.length - 1]
    ctx.emit({ hops: ['autoscaler', 'storage'], color: COLORS.sync, tag: `${gib(last.from)} to ${gib(last.to)}` })
    for (const e of done) ctx.log('autoscaler', `hour ${r1(e.at)}: free <= 10% for 5 min, allocated ${gib(e.from)} -> ${gib(e.to)}`, 'info')
    if (o.allocated >= STORAGE_MAX) ctx.log('autoscaler', `maximum storage threshold ${gib(STORAGE_MAX)} reached: no more autoscaling`, 'warn')
  }
  const status: Step = (ctx) => {
    if (o.full) {
      ctx.emit({ hops: ['storage', 'autoscaler'], color: COLORS.error, tag: 'storage-full' })
      ctx.log('storage', `${gib(o.allocated)} allocated, 0 GiB free: instance status storage-full`, 'err')
    } else if (o.hoursToFull === null) {
      ctx.emit({ hops: ['storage', 'autoscaler'], color: COLORS.hit, tag: `${gib(o.free)} free` })
      ctx.log('storage', `${gib(o.free)} free; the slot no longer holds WAL`, 'ok')
    } else {
      ctx.emit({ hops: ['storage', 'autoscaler'], color: o.hoursToFull < 12 ? COLORS.miss : COLORS.hit, tag: `full in ${o.hoursToFull} h` })
      ctx.log('storage', `${gib(o.free)} free of ${gib(o.allocated)}; full in ${o.hoursToFull} h at ${STORAGE_RATE} GiB/h`, o.hoursToFull < 12 ? 'warn' : 'info')
    }
  }
  return [write, slot, scale, status, () => {}]
}

/** One step per cycle: writes, the slot, the autoscaler, the volume, then a pause. */
export function pgstorageCycle(round: number, ctx: SimContext) {
  const steps = pgstorageSteps(pgstorageParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.4
}

export function pgstorageStats(ctx: SimContext): Stat[] {
  const s = pgstorageParams(ctx.params)
  const o = pgstorageOutcome(s)
  return [
    { node: 'storage', label: 'Free storage', value: gib(o.free), num: o.free, tone: o.full ? 'bad' : o.free < o.allocated / 10 ? 'bad' : 'good' },
    { node: 'storage', label: 'Allocated storage', value: gib(o.allocated), num: o.allocated },
    { node: 'storage', label: 'Hours to full', value: o.hoursToFull === null ? (o.lost ? 'not filling' : `never: capped at ${s.cap} GiB`) : `${o.hoursToFull} h`, num: o.hoursToFull ?? undefined, tone: o.hoursToFull === null ? 'good' : 'bad' },
    { node: 'primary', label: 'Retained WAL', value: gib(o.retained), num: o.retained, tone: o.retained > STORAGE_MAX_WAL ? 'bad' : 'good' },
    { node: 'primary', label: 'Server', value: o.full ? 'down: WAL disk full' : 'accepting writes', tone: o.full ? 'bad' : 'good', failure: o.full ? 'The WAL disk is full' : undefined },
    { node: 'consumer', label: 'Slot wal_status', value: o.walStatus, tone: o.walStatus === 'lost' ? 'bad' : o.walStatus === 'extended' ? 'neutral' : 'good' },
    { node: 'consumer', label: 'Consumer stopped for', value: `${s.hours} h`, num: s.hours },
    { node: 'app', label: 'WAL written', value: `${STORAGE_RATE} GiB/h`, num: STORAGE_RATE },
    { node: 'autoscaler', label: 'Autoscaling events', value: String(o.scaled), num: o.scaled },
    { node: 'autoscaler', label: 'Instance status', value: o.status, tone: o.full ? 'bad' : 'good' },
  ]
}

export function pgstorageConfig(ctx: SimContext): ConfigFile[] {
  const s = pgstorageParams(ctx.params)
  const o = pgstorageOutcome(s)
  return [
    {
      node: 'primary',
      path: 'DB parameter group (PostgreSQL settings)',
      text: [
        'rds.logical_replication = 1',
        `max_wal_size = 6GB          # RDS default at 100 GB or more`,
        s.cap >= 0 ? `max_slot_wal_keep_size = ${s.cap}GB` : 'max_slot_wal_keep_size = -1   # default: unlimited',
      ].join('\n'),
    },
    {
      node: 'consumer',
      path: 'pg_replication_slots',
      text: [
        ' slot_name  | active | wal_status | safe_wal_size',
        ` cdc_orders | f      | ${o.walStatus.padEnd(10)} | ${o.safeWal === null ? '(null)' : `${o.safeWal} GiB`}`,
        o.lost ? 'invalidation_reason = wal_removed' : `retained by the slot: ${gib(o.retained)}`,
      ].join('\n'),
    },
    {
      node: 'autoscaler',
      path: 'storage autoscaling',
      text: s.autoscale
        ? [
          `AllocatedStorage: ${o.allocated} GiB   MaxAllocatedStorage: ${STORAGE_MAX} GiB`,
          'scale when free <= 10% for 5 min, after optimization, < 4 per 24 h',
          'add max(10 GiB, 10% of allocated, 7 h predicted growth)',
          ...o.events.map((e) => `hour ${r1(e.at)}: ${e.from} -> ${e.to} GiB`),
        ].join('\n')
        : `AllocatedStorage: ${STORAGE_ALLOC} GiB   (no MaxAllocatedStorage: autoscaling off)`,
    },
  ]
}
