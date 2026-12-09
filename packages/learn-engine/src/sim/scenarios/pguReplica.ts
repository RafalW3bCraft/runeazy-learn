import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Read replicas in practice: stale reads after a write, and cleanup conflicts on a hot standby ──
//
// PostgreSQL 19 docs 26.4 Hot Standby: data on a standby is eventually consistent with the primary; a transaction's
// changes become visible to new snapshots on the standby once its commit record is replayed. 26.4.2: applying a vacuum
// cleanup record conflicts with standby queries whose snapshots can still see the rows to be removed; the standby
// cannot skip the record, so it delays replay and then cancels the query. max_standby_streaming_delay (19.6.3, default
// 30 s, -1 waits forever) is "the maximum total time allowed to apply WAL data once it has been received", not a
// query's run time: standby.c GetStandbyLimitTime returns the WAL receipt time plus the delay. The cancelled query gets
// ERROR "canceling statement due to conflict with recovery" with SQLSTATE 40001 (postgres.c
// report_recovery_conflict) and is counted in pg_stat_database_conflicts.confl_snapshot. While replay waits, every
// later change waits too, so every reader of the standby falls behind. hot_standby_feedback (default off) sends the
// standby's xmin to the primary at most once per wal_receiver_status_interval (default 10 s; walreceiver.c), so VACUUM
// keeps the rows and no cleanup conflict happens, at the cost of bloat on the primary. 26.2.9 (new in 19): an
// application can read its own writes from an asynchronous standby by taking pg_current_wal_insert_lsn() on the
// primary after the commit and running WAIT FOR LSN on the standby. GitLab's database load balancer instead sticks a
// user to the primary after a write until a replica's pg_last_wal_replay_lsn() has reached the write's LSN (or 30 s).
//
// The story, all this example's numbers: users save an edit (an UPDATE) 50 times a second and reload the page 1 s
// later, reading the row they changed. Normal replay lag is 0.2 s, so that read is fresh. At t = 0 a report starts
// one long SELECT on the replica. At t = 20 s a cleanup record for rows the report can still see arrives (autovacuum
// on the primary removed them; by then the standby has sent feedback at least once when it is on).
// Simplifications: one replica, one conflicting cleanup record, no other conflict kinds (locks, buffer pins); the
// replica replays its backlog at once when replay resumes; a cancelled report is not retried; each save makes one
// dead row version, and with feedback the primary keeps every version made during the report; other users' reads
// are not counted, only each user's read of their own save.

export type PgreplicaRoute = 'replica' | 'wait' | 'sticky'
export type PgreplicaRule = 'delay' | 'forever' | 'feedback'
export interface PgreplicaSetup { route: PgreplicaRoute; len: number; rule: PgreplicaRule }

/** This example's: user saves (UPDATEs) per second, each followed by a read of the same row. */
export const PGREPLICA_SAVES = 50
/** This example's: seconds between a save and the user's read of it. */
export const PGREPLICA_READ_AFTER = 1
/** This example's: seconds into the report when the conflicting cleanup record arrives. */
export const PGREPLICA_CLEANUP_AT = 20
/** max_standby_streaming_delay default (PostgreSQL 19 docs 19.6.3). */
export const PGREPLICA_DELAY = 30
/** wal_receiver_status_interval default: hot_standby_feedback is sent at most this often. */
export const PGREPLICA_STATUS_INTERVAL = 10
/** GitLab: a user stays stuck to the primary for up to 30 s after a write. */
export const PGREPLICA_STICK_MAX = 30
/** This example's normal replay lag, in seconds. */
export const PGREPLICA_NORMAL_LAG = 0.2

export function pgreplicaParams(params: Params): PgreplicaSetup {
  return {
    route: p(params, 'route', 'replica') as PgreplicaRoute,
    len: Number(p(params, 'len', 60)),
    rule: p(params, 'rule', 'delay') as PgreplicaRule,
  }
}

export function pgreplicaOutcome(s: PgreplicaSetup) {
  const conflict = s.rule !== 'feedback' && s.len > PGREPLICA_CLEANUP_AT
  const wanted = conflict ? s.len - PGREPLICA_CLEANUP_AT : 0
  // max_standby_streaming_delay counts from the WAL's receipt: the record arrived at 20 s, so the limit is 50 s
  const paused = s.rule === 'delay' ? Math.min(wanted, PGREPLICA_DELAY) : wanted
  const cancelled = conflict && s.rule === 'delay' && wanted > PGREPLICA_DELAY
  const cancelAt = cancelled ? PGREPLICA_CLEANUP_AT + PGREPLICA_DELAY : null
  const reportEnd = cancelled ? PGREPLICA_CLEANUP_AT + PGREPLICA_DELAY : s.len
  // saves committed after replay stopped, whose read 1 s later still finds replay stopped
  const behind = PGREPLICA_SAVES * Math.max(0, paused - PGREPLICA_READ_AFTER)
  const stale = s.route === 'replica' ? behind : 0
  const onPrimary = s.route === 'sticky' ? behind : 0
  const waited = s.route === 'wait' ? behind : 0
  const longestWait = s.route === 'wait' ? Math.max(0, paused - PGREPLICA_READ_AFTER) : 0
  const held = s.rule === 'feedback' ? PGREPLICA_SAVES * s.len : 0
  return {
    conflict,
    paused,
    worstLag: Math.max(paused, PGREPLICA_NORMAL_LAG),
    cancelled,
    cancels: cancelled ? 1 : 0,
    cancelAt,
    reportEnd,
    behind,
    stale,
    onPrimary,
    waited,
    longestWait,
    held,
    delaySetting: s.rule === 'forever' ? '-1' : '30s',
    feedback: s.rule === 'feedback',
  }
}

type Step = (ctx: SimContext) => void
const RULE_TEXT: Record<PgreplicaRule, string> = {
  delay: 'max_standby_streaming_delay = 30s, hot_standby_feedback = off',
  forever: 'max_standby_streaming_delay = -1, hot_standby_feedback = off',
  feedback: 'max_standby_streaming_delay = 30s, hot_standby_feedback = on',
}

function pgreplicaSteps(s: PgreplicaSetup): Step[] {
  const o = pgreplicaOutcome(s)
  const normal: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'UPDATE notes, COMMIT', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: 'WAL stream', delay: 0.3 })
    ctx.emit({ hops: ['app', 'replica'], color: COLORS.request, tag: 'SELECT, 1 s later', back: true, backColor: COLORS.hit, backTag: 'fresh', delay: 0.8 })
    ctx.emit({ hops: ['report', 'replica'], color: COLORS.sync, tag: `report SELECT, ${s.len} s`, delay: 1 })
    ctx.log('replica', `replay lag ${PGREPLICA_NORMAL_LAG} s: each user's read 1 s after a save sees it`, 'info')
    ctx.log('report', `t=0  long SELECT starts on the replica; its snapshot runs ${s.len} s`, 'info')
    if (o.feedback) ctx.log('replica', 'hot_standby_feedback: the report\'s xmin goes to the primary every 10 s', 'info')
  }
  const cleanup: Step = (ctx) => {
    if (o.feedback) {
      ctx.emit({ hops: ['replica', 'primary'], color: COLORS.sync, tag: 'feedback: xmin of report' })
      ctx.emit({ hops: ['vacuum', 'primary'], color: COLORS.miss, tag: 'VACUUM notes', back: true, backColor: COLORS.miss, backTag: 'dead rows kept', delay: 0.4 })
      ctx.log('vacuum', `dead row versions newer than the report's xmin are not yet removable`, 'warn')
      ctx.log('primary', 'pg_stat_replication.backend_xmin = the report\'s xmin', 'info')
      return
    }
    if (!o.conflict) {
      ctx.emit({ hops: ['vacuum', 'primary'], color: COLORS.request, tag: 'VACUUM notes', back: true, backColor: COLORS.hit, backTag: 'removed' })
      ctx.log('report', `t=${s.len}  report finished before the cleanup record arrived`, 'ok')
      return
    }
    ctx.emit({ hops: ['vacuum', 'primary'], color: COLORS.request, tag: 'VACUUM notes', back: true, backColor: COLORS.hit, backTag: 'removed' })
    ctx.emit({ hops: ['primary', 'replica'], color: COLORS.miss, tag: 'cleanup record', delay: 0.4 })
    ctx.log('vacuum', 'autovacuum removed dead versions: the primary knows of no query needing them', 'info')
    ctx.log('replica', `t=${PGREPLICA_CLEANUP_AT}  cleanup record conflicts with the report's snapshot: replay waits`, 'warn')
    ctx.log('replica', 'LOG:  recovery still waiting after 1000.152 ms: recovery conflict on snapshot', 'warn')
  }
  const waiting: Step = (ctx) => {
    if (!o.paused) {
      ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'UPDATE notes, COMMIT', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: 'WAL stream', delay: 0.3 })
      ctx.emit({ hops: ['app', 'replica'], color: COLORS.request, tag: 'SELECT, 1 s later', back: true, backColor: COLORS.hit, backTag: 'fresh', delay: 0.8 })
      ctx.log('replica', 'replay never stops: every read 1 s after a save is fresh', 'ok')
      return
    }
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'UPDATE notes, COMMIT', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['primary', 'replica'], color: COLORS.miss, tag: 'WAL waits, not replayed', delay: 0.3 })
    if (s.route === 'replica') {
      ctx.emit({ hops: ['app', 'replica'], color: COLORS.request, tag: 'SELECT, 1 s later', back: true, backColor: COLORS.miss, backTag: 'old row', delay: 0.8 })
      ctx.log('app', `${o.stale} reads of a user's own save came back without it`, 'err')
    } else if (s.route === 'wait') {
      ctx.emit({ hops: ['app', 'replica'], color: COLORS.request, tag: "WAIT FOR LSN '0/3A0F2C8'", back: true, backColor: COLORS.miss, backTag: 'waiting', delay: 0.8 })
      ctx.log('app', `WAIT FOR LSN blocks until replay passes the save: up to ${o.longestWait} s`, 'warn')
    } else {
      ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'SELECT, stuck to primary', back: true, backColor: COLORS.hit, delay: 0.8 })
      ctx.log('app', `replica behind the save's LSN: ${o.onPrimary} reads sent to the primary`, 'warn')
    }
    ctx.log('replica', `replay paused ${o.paused} s: every reader of this replica falls behind`, 'warn')
  }
  const resolve: Step = (ctx) => {
    if (o.cancelled) {
      ctx.emit({ hops: ['replica', 'report'], color: COLORS.error, tag: 'ERROR 40001' })
      ctx.log('report', `t=${o.cancelAt}  ERROR:  canceling statement due to conflict with recovery`, 'err')
      ctx.log('report', 'DETAIL:  User query might have needed to see row versions that must be removed.', 'err')
      ctx.log('replica', 'pg_stat_database_conflicts.confl_snapshot + 1; replay resumes', 'warn')
    } else {
      ctx.emit({ hops: ['replica', 'report'], color: COLORS.hit, tag: `report done, ${s.len} s` })
      ctx.log('report', `t=${s.len}  report finished`, 'ok')
      if (o.paused) ctx.log('replica', `LOG:  recovery finished waiting after ${o.paused * 1000}.000 ms: recovery conflict on snapshot`, 'info')
    }
  }
  const after: Step = (ctx) => {
    ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: o.paused ? 'backlog replayed' : 'WAL stream' })
    if (o.feedback) {
      ctx.emit({ hops: ['vacuum', 'primary'], color: COLORS.request, tag: 'VACUUM notes', back: true, backColor: COLORS.hit, backTag: `${o.held} removed`, delay: 0.4 })
      ctx.log('vacuum', `after the report: the ${o.held} dead versions it held back are removable`, 'ok')
    }
    ctx.log('replica', RULE_TEXT[s.rule], 'info')
  }
  return [normal, cleanup, waiting, resolve, after, () => {}]
}

/** One stage of the report and its conflict per cycle, then a pause before it repeats. */
export function pgreplicaCycle(round: number, ctx: SimContext) {
  const steps = pgreplicaSteps(pgreplicaParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgreplicaStats(ctx: SimContext): Stat[] {
  const s = pgreplicaParams(ctx.params)
  const o = pgreplicaOutcome(s)
  return [
    { node: 'app', label: 'Stale own-write reads', value: String(o.stale), num: o.stale, tone: o.stale ? 'bad' : 'good' },
    { node: 'app', label: 'Own-write reads on primary', value: String(o.onPrimary), num: o.onPrimary },
    { node: 'app', label: 'Longest own-write wait', value: `${o.longestWait} s`, num: o.longestWait, tone: o.longestWait ? 'bad' : 'neutral' },
    { node: 'report', label: 'Report query', value: o.cancelled ? `cancelled at ${o.cancelAt} s` : `finished at ${s.len} s`, tone: o.cancelled ? 'bad' : 'good', failure: o.cancelled ? 'Report cancelled by a recovery conflict' : undefined },
    { node: 'report', label: 'Reports cancelled', value: String(o.cancels), num: o.cancels, tone: o.cancels ? 'bad' : 'good' },
    { node: 'replica', label: 'Replay paused', value: `${o.paused} s`, num: o.paused, tone: o.paused ? 'bad' : 'good' },
    { node: 'replica', label: 'Replica lag, worst', value: `${o.worstLag} s`, num: o.worstLag },
    { node: 'primary', label: 'backend_xmin from replica', value: o.feedback ? "the report's xmin" : 'null' },
    { node: 'vacuum', label: 'Dead rows held back', value: String(o.held), num: o.held, tone: o.held ? 'bad' : 'good' },
  ]
}

export function pgreplicaConfig(ctx: SimContext): ConfigFile[] {
  const s = pgreplicaParams(ctx.params)
  const o = pgreplicaOutcome(s)
  const files: ConfigFile[] = [{
    node: 'replica',
    path: 'postgresql.conf (replica)',
    text: [
      'hot_standby = on                        # the default',
      `max_standby_streaming_delay = ${o.delaySetting}${s.rule === 'forever' ? '        # wait forever' : '       # the default'}`,
      `hot_standby_feedback = ${o.feedback ? 'on ' : 'off'}${o.feedback ? '                # default off' : '               # the default'}`,
      'wal_receiver_status_interval = 10s      # the default',
      'log_recovery_conflict_waits = on        # default off',
    ].join('\n'),
  }, {
    node: 'replica',
    path: 'SELECT * FROM pg_stat_database_conflicts (replica)',
    text: ['datname | confl_snapshot | confl_lock', `notes   | ${String(o.cancels).padEnd(14)} | 0`].join('\n'),
  }]
  files.push({
    node: 'app',
    path: 'this example',
    text: [
      `${PGREPLICA_SAVES} saves a second; each user reads their row ${PGREPLICA_READ_AFTER} s later`,
      `report: one SELECT on the replica, ${s.len} s; cleanup record at ${PGREPLICA_CLEANUP_AT} s`,
      o.paused ? `replay paused ${o.paused} s: ${o.behind} reads come before their save is replayed` : 'replay never paused',
      s.route === 'replica' ? 'reads go to the replica as they are' : s.route === 'wait' ? 'reads run WAIT FOR LSN on the replica first' : 'reads stick to the primary until the replica has the LSN',
    ].join('\n'),
  })
  return files
}
