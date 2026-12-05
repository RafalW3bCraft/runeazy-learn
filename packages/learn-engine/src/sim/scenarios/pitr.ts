import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Point-in-time recovery after a DROP TABLE ──
//
// PostgreSQL 19 docs, 25.3 Continuous Archiving and PITR and 19.5.5 Recovery Target; REL_19_STABLE xlogrecovery.c.
// A shop's primary archives every completed 16 MB WAL segment with archive_command, and pg_basebackup took a base
// backup `hours` hours before 14:00. At 14:00:03 a cleanup script meant for staging runs DROP TABLE orders on
// production. The on-call runs pg_switch_wal() so the segment holding the DROP is archived, copies the base backup to a
// new host and starts it with recovery.signal and a restore_command. With recovery_target_time = 14:00:00 and
// recovery_target_inclusive on (the default), replay stops before the first commit later than 14:00:00, which is the
// DROP, and pauses (recovery_target_action defaults to pause). With no target, replay runs to the end of WAL and
// replays the DROP too. If a segment the replay needs is missing (here the one starting at 09:30), replay ends there:
// with a target set the server stops with FATAL "recovery ended before configured recovery target was reached";
// with none it ends recovery at the gap and promotes, without an error. A gap before the base backup does not matter.
// A pg_dump is a logical copy of the moment it started and cannot be used for WAL replay.
// This example's numbers, not PostgreSQL's: 100 segments an hour, 600 orders an hour, 2,400,000 rows in orders, a
// 200 GB backup copied in 500 s (400 MB/s), replay at 0.4 s a segment, and 120 minutes for a pg_restore.

export type PitrSource = 'basebackup' | 'dump'
export type PitrTarget = 'before' | 'latest'
export interface PitrSetup { source: PitrSource; hours: number; target: PitrTarget; gap: boolean }
export type PitrKind = 'paused' | 'replayed' | 'fatal' | 'gap' | 'dump'

export const PITR_SEG_PER_HOUR = 100
export const PITR_ORDERS_PER_HOUR = 600
export const PITR_TABLE_ROWS = 2_400_000
export const PITR_COPY_S = 500
export const PITR_REPLAY_S = 0.4
export const PITR_DUMP_MIN = 120
/** The missing segment starts at 09:30, 4.5 hours before 14:00. */
export const PITR_GAP_HOURS = 4.5
/** WAL segment number at 14:00:00 on timeline 1 (this example's). */
const SEG_AT_14 = 0x4b12
const DROP_XID = 48213
const DAY = '2026-12-04'

export function pitrParams(params: Params): PitrSetup {
  return {
    source: p(params, 'source', 'basebackup') as PitrSource,
    hours: Number(p(params, 'hours', 12)),
    target: p(params, 'target', 'before') as PitrTarget,
    gap: Boolean(p(params, 'gap', false)),
  }
}

const two = (n: number) => String(n).padStart(2, '0')
/** The clock time `hours` before 14:00. */
export function pitrClock(hours: number) {
  const t = 14 - hours
  return t < 0 ? `yesterday ${two(t + 24)}:00` : `${two(t)}:00`
}
const hex8 = (n: number) => n.toString(16).toUpperCase().padStart(8, '0')
/** WAL file name for segment number `seg` on timeline 1 (16 MB segments: 256 per 4 GB). */
export const walFile = (seg: number) => `00000001${hex8(seg >>> 8)}${hex8(seg & 0xff)}`
const lsn = (seg: number, offset: number) => `${(seg >>> 8).toString(16).toUpperCase()}/${hex8(((seg & 0xff) << 24) + offset)}`
const fmt = (n: number) => n.toLocaleString('en-GB')

export function pitrOutcome(s: PitrSetup) {
  const backupSeg = SEG_AT_14 - s.hours * PITR_SEG_PER_HOUR
  const gapSeg = SEG_AT_14 - PITR_GAP_HOURS * PITR_SEG_PER_HOUR
  const from = pitrClock(s.hours)
  if (s.source === 'dump') {
    return { kind: 'dump' as PitrKind, lost: s.hours * PITR_ORDERS_PER_HOUR, segments: 0, minutes: PITR_DUMP_MIN, recoveredTo: `${from}, the dump`, state: 'Dump restored', backupSeg, gapSeg, gapHit: false, from }
  }
  // the base backup needs WAL from its own start: a gap before that does not matter
  const gapHit = s.gap && s.hours > PITR_GAP_HOURS
  const segments = gapHit ? (s.hours - PITR_GAP_HOURS) * PITR_SEG_PER_HOUR : s.hours * PITR_SEG_PER_HOUR + 1
  const minutes = Math.round((PITR_COPY_S + segments * PITR_REPLAY_S) / 60)
  const base = { segments, minutes, backupSeg, gapSeg, gapHit, from }
  if (gapHit) {
    const fatal = s.target === 'before'
    return { ...base, kind: (fatal ? 'fatal' : 'gap') as PitrKind, lost: PITR_GAP_HOURS * PITR_ORDERS_PER_HOUR, recoveredTo: '09:29:59', state: fatal ? 'FATAL: ended before target' : 'Ended at the gap' }
  }
  if (s.target === 'latest') return { ...base, kind: 'replayed' as PitrKind, lost: PITR_TABLE_ROWS, recoveredTo: '14:00:03, after the DROP', state: 'Replayed the DROP' }
  return { ...base, kind: 'paused' as PitrKind, lost: 0, recoveredTo: '14:00:00', state: 'Paused at the target' }
}

type Step = (ctx: SimContext) => void

function pitrSteps(s: PitrSetup): Step[] {
  const o = pitrOutcome(s)
  const traffic: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'INSERT order', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['primary', 'archive'], color: COLORS.sync, tag: '16 MB segment', delay: 0.5 })
    ctx.log('archive', `/archive/${walFile(SEG_AT_14 - 1)}  16 MB  archived 13:59:24`, 'info')
  }
  const drop: Step = (ctx) => {
    ctx.emit({ hops: ['ops', 'primary'], color: COLORS.error, tag: 'DROP TABLE orders' })
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'INSERT order', dropAt: 1, dropTag: 'no such table', delay: 1.2 })
    ctx.log('ops', '14:00:03 psql prod: DROP TABLE orders;   -- meant for staging', 'warn')
    ctx.log('app', 'ERROR:  relation "orders" does not exist', 'err')
  }
  if (o.kind === 'dump') {
    return [traffic, drop,
      (ctx) => {
        ctx.emit({ hops: ['archive', 'restore'], color: COLORS.sync, tag: `dump from ${o.from}` })
        ctx.log('restore', `pg_restore -d shop /backups/shop-${o.from.replace(/\D/g, '')}.dump   (${PITR_DUMP_MIN} min: load rows, build indexes)`, 'info')
      },
      (ctx) => {
        ctx.emit({ hops: ['restore', 'ops'], color: COLORS.miss, tag: `orders as of ${o.from}` })
        ctx.log('restore', `orders restored as of ${o.from}: ${fmt(o.lost)} orders since then are missing`, 'warn')
        ctx.log('ops', 'a dump holds one moment: there is no WAL to replay onto it', 'warn')
      },
      () => {}]
  }
  const prepare: Step = (ctx) => {
    ctx.emit({ hops: ['ops', 'primary'], color: COLORS.request, tag: 'pg_switch_wal()' })
    ctx.emit({ hops: ['primary', 'archive'], color: COLORS.sync, tag: 'segment with 14:00:03', delay: 0.6 })
    ctx.log('ops', 'SELECT pg_switch_wal();   -- archive the segment that holds 14:00:03', 'info')
  }
  const copy: Step = (ctx) => {
    ctx.emit({ hops: ['archive', 'restore'], color: COLORS.sync, tag: `base backup ${o.from}` })
    ctx.log('restore', `base backup from ${o.from} copied: 200 GB in ${PITR_COPY_S} s; recovery.signal created`, 'info')
  }
  const replay: Step = (ctx) => {
    for (let i = 0; i < 3; i++) ctx.emit({ hops: ['archive', 'restore'], color: COLORS.request, tag: i === 0 ? 'restore_command' : undefined, delay: i * 0.35 })
    ctx.log('restore', s.target === 'before' ? `LOG:  starting point-in-time recovery to ${DAY} 14:00:00+00` : 'LOG:  starting archive recovery', 'info')
    ctx.log('restore', `LOG:  restored log file "${walFile(o.backupSeg)}" from archive`, 'info')
    ctx.log('restore', `LOG:  redo starts at ${lsn(o.backupSeg, 0x28)}`, 'info')
    ctx.log('restore', `LOG:  consistent recovery state reached at ${lsn(o.backupSeg + 16, 0x1a3b0)}`, 'info')
  }
  const promoted = (ctx: SimContext) => {
    ctx.log('restore', 'LOG:  selected new timeline ID: 2', 'info')
    ctx.log('restore', 'LOG:  archive recovery complete', 'info')
    ctx.log('restore', 'LOG:  database system is ready to accept connections', 'ok')
  }
  const end: Step[] = []
  if (o.kind === 'paused') {
    end.push((ctx) => {
      ctx.emit({ hops: ['restore', 'ops'], color: COLORS.hit, tag: 'paused at 14:00:00' })
      ctx.log('restore', `LOG:  recovery stopping before commit of transaction ${DROP_XID}, time ${DAY} 14:00:03.214+00`, 'ok')
      ctx.log('restore', 'LOG:  pausing at the end of recovery', 'info')
      ctx.log('restore', 'HINT:  Execute pg_wal_replay_resume() to promote.', 'info')
    }, (ctx) => {
      ctx.emit({ hops: ['ops', 'restore'], color: COLORS.request, tag: 'SELECT count(*)', back: true, backColor: COLORS.hit, backTag: fmt(PITR_TABLE_ROWS) })
      ctx.emit({ hops: ['ops', 'restore'], color: COLORS.request, tag: 'pg_wal_replay_resume()', delay: 1.4 })
      ctx.log('ops', `SELECT count(*) FROM orders;  -> ${fmt(PITR_TABLE_ROWS)}, the table is back`, 'ok')
      ctx.log('restore', `LOG:  redo done at ${lsn(SEG_AT_14, 0x3a10)}`, 'info')
      ctx.log('restore', `LOG:  last completed transaction was at log time ${DAY} 13:59:57.9+00`, 'info')
      promoted(ctx)
    })
  } else if (o.kind === 'replayed') {
    end.push((ctx) => {
      ctx.log('restore', `LOG:  redo done at ${lsn(SEG_AT_14, 0x3e88)}`, 'info')
      ctx.log('restore', `LOG:  last completed transaction was at log time ${DAY} 14:00:03.214+00`, 'warn')
      promoted(ctx)
    }, (ctx) => {
      ctx.emit({ hops: ['ops', 'restore'], color: COLORS.request, tag: 'SELECT count(*)', back: true, backColor: COLORS.error, backTag: 'no such table' })
      ctx.log('ops', 'SELECT count(*) FROM orders;  -> ERROR:  relation "orders" does not exist', 'err')
    })
  } else {
    end.push((ctx) => {
      ctx.emit({ hops: ['archive', 'restore'], color: COLORS.error, tag: '09:30 segment missing' })
      ctx.log('restore', `cp: cannot stat '/archive/${walFile(o.gapSeg)}': No such file or directory`, 'warn')
      ctx.log('restore', `LOG:  redo done at ${lsn(o.gapSeg - 1, 0xfff0a8)}`, 'info')
      ctx.log('restore', `LOG:  last completed transaction was at log time ${DAY} 09:29:59.6+00`, 'warn')
      if (o.kind === 'fatal') {
        ctx.emit({ hops: ['restore', 'ops'], color: COLORS.error, tag: 'FATAL', delay: 0.8 })
        ctx.log('restore', 'FATAL:  recovery ended before configured recovery target was reached', 'err')
      } else {
        ctx.emit({ hops: ['restore', 'ops'], color: COLORS.miss, tag: 'promoted at 09:29:59', delay: 0.8 })
        promoted(ctx)
        ctx.log('ops', `no error, but ${fmt(o.lost)} orders after 09:29:59 are missing`, 'warn')
      }
    })
  }
  return [traffic, drop, prepare, copy, replay, ...end, () => {}]
}

/** One step of the incident and its recovery per cycle, then a pause before it repeats. */
export function pitrCycle(round: number, ctx: SimContext) {
  const steps = pitrSteps(pitrParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pitrStats(ctx: SimContext): Stat[] {
  const s = pitrParams(ctx.params)
  const o = pitrOutcome(s)
  return [
    { node: 'app', label: 'Orders lost', value: fmt(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good' },
    { node: 'ops', label: 'Restore time', value: `${o.minutes} min`, num: o.minutes },
    { node: 'archive', label: 'WAL segments replayed', value: fmt(o.segments), num: o.segments },
    { node: 'restore', label: 'Recovered to', value: o.recoveredTo },
    { node: 'restore', label: 'Recovery', value: o.state, tone: o.kind === 'paused' ? 'good' : 'bad', failure: o.kind === 'fatal' ? 'Recovery ended before the target' : undefined },
  ]
}

export function pitrConfig(ctx: SimContext): ConfigFile[] {
  const s = pitrParams(ctx.params)
  const o = pitrOutcome(s)
  const files: ConfigFile[] = [{
    node: 'primary',
    path: 'postgresql.conf (primary)',
    text: [
      'wal_level = replica',
      'archive_mode = on',
      "archive_command = 'test ! -f /archive/%f && cp %p /archive/%f'",
      'archive_timeout = 60',
    ].join('\n'),
  }]
  if (s.source === 'dump') {
    files.push({ node: 'archive', path: 'backup host', text: `/backups/shop-${o.from.replace(/\D/g, '')}.dump   pg_dump -Fc, taken at ${o.from}\n(a dump cannot be replayed forward with WAL)` })
    return files
  }
  files.push({
    node: 'archive',
    path: 'backup host',
    text: [
      `/backups/base-${o.from.replace(/\D/g, '')}/   pg_basebackup, 200 GB, backup_manifest`,
      `/archive/${walFile(o.backupSeg)}   first segment the backup needs`,
      s.gap ? `/archive/${walFile(o.gapSeg)}   MISSING (09:30)${o.gapHit ? '' : ', before the backup: not needed'}` : `/archive/...   ${fmt(o.segments)} segments, no gap`,
      `/archive/${walFile(SEG_AT_14)}   holds 14:00:03 (after pg_switch_wal)`,
    ].join('\n'),
  })
  files.push({
    node: 'restore',
    path: 'postgresql.auto.conf (restore host)',
    text: [
      "restore_command = 'cp \"/archive/%f\" \"%p\"'",
      s.target === 'before' ? `recovery_target_time = '${DAY} 14:00:00+00'` : '# no recovery target: replay to the end of WAL',
      s.target === 'before' ? "recovery_target_action = 'pause'   # the default" : '# then promote',
      '# and an empty recovery.signal in the data directory',
    ].join('\n'),
  })
  return files
}
