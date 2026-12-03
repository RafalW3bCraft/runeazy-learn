import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Managed databases: what a managed deployment does when things go wrong ──
//
// Three Amazon RDS deployments: Single-AZ, Multi-AZ with one synchronous standby (failover typically 60-120 seconds;
// the model uses 120) and a Multi-AZ DB cluster with two readable standbys (failover typically under 35 seconds,
// zero data loss). Automated backups upload transaction logs every five minutes, so a point-in-time restore can lose
// up to five minutes of writes. Events: the primary's Availability Zone fails (a Single-AZ instance and its storage
// are lost, so it must be restored from backup in another zone); an OS update in the maintenance window (Multi-AZ patches
// the standby first, then fails over); or a table is dropped by mistake, which replication copies to every standby,
// so only a point-in-time restore helps. Restore and Single-AZ maintenance times are assumptions: 30 and 10 minutes.

export const FAILOVER_S: Record<string, number> = { maz: 120, cluster: 35 }
export const RESTORE_MIN = 30
export const SINGLE_MAINT_MIN = 10
export const LOG_INTERVAL_MIN = 5
export interface DbSetup { deploy: string; event: string }

export function dbParams(params: Params): DbSetup {
  return { deploy: String(p(params, 'deploy', 'single')), event: String(p(params, 'event', 'none')) }
}

export function dbOutcome(s: DbSetup) {
  const multi = s.deploy !== 'single'
  let downS = 0, lostMin = 0, how = 'serving normally', standbyHelps = false
  if (s.event === 'az') {
    if (multi) { downS = FAILOVER_S[s.deploy]; how = 'failed over to a standby'; standbyHelps = true }
    else { downS = RESTORE_MIN * 60; lostMin = LOG_INTERVAL_MIN; how = 'restored from backup in another zone' }
  } else if (s.event === 'maint') {
    if (multi) { downS = FAILOVER_S[s.deploy]; how = 'standby patched, then failover'; standbyHelps = true }
    else { downS = SINGLE_MAINT_MIN * 60; how = 'offline during the update' }
  } else if (s.event === 'drop') {
    downS = RESTORE_MIN * 60; lostMin = LOG_INTERVAL_MIN; how = 'point-in-time restore; standbys dropped it too'
  }
  return {
    multi, downS, lostMin, how, standbyHelps,
    downLabel: downS === 0 ? 'none' : downS >= 60 && downS % 60 === 0 ? `${downS / 60} min` : `${downS} s`,
    readers: s.deploy === 'cluster' ? 2 : 0,
    copies: s.deploy === 'single' ? 1 : s.deploy === 'maz' ? 2 : 3,
  }
}

/** Writes reach the primary and its standbys; events show what the deployment does. */
export function dbCycle(_round: number, ctx: SimContext) {
  const s = dbParams(ctx.params)
  const o = dbOutcome(s)
  ctx.emit({ hops: ['app', 'primary'], color: COLORS.write, tag: 'write' })
  if (o.multi) ctx.emit({ hops: ['primary', 'standby'], color: COLORS.sync, tag: s.deploy === 'cluster' ? 'semisynchronous' : 'synchronous', delay: 0.4 })
  if (o.readers) ctx.emit({ hops: ['app', 'standby'], color: COLORS.hit, tag: 'reads on standbys', delay: 0.6 })
  ctx.emit({ hops: ['primary', 'backup'], color: COLORS.sync, tag: `logs every ${LOG_INTERVAL_MIN} min`, delay: 0.8 })
  if (s.event !== 'none') {
    const tone = o.downS > 300 ? 'err' : 'warn'
    if (s.event === 'drop') ctx.emit({ hops: ['backup', 'primary'], color: COLORS.miss, tag: 'restore to before the drop', delay: 1.2 })
    else if (o.multi) ctx.emit({ hops: ['standby', 'app'], color: COLORS.hit, tag: `new primary in ${o.downLabel}`, delay: 1.2 })
    else ctx.emit({ hops: ['app', 'primary'], color: COLORS.error, tag: 'down', delay: 1.2, dropAt: 1, dropTag: `${o.downLabel} offline` })
    ctx.log('primary', `${o.how}: down ${o.downLabel}, up to ${o.lostMin} min of writes lost`, tone)
  }
  return 2.6
}

export function dbStats(ctx: SimContext): Stat[] {
  const s = dbParams(ctx.params)
  const o = dbOutcome(s)
  return [
    { node: 'app', label: 'Downtime', value: o.downLabel, num: o.downS, tone: o.downS > 300 ? 'bad' : o.downS > 0 ? 'neutral' : 'good' },
    { node: 'backup', label: 'Writes lost', value: o.lostMin ? `up to ${o.lostMin} min` : 'none', num: o.lostMin, tone: o.lostMin ? 'bad' : 'good' },
    { node: 'standby', label: 'Standby helps', value: s.event === 'none' ? 'n/a' : o.standbyHelps ? 'yes' : 'no', num: o.standbyHelps ? 1 : 0 },
    { node: 'standby', label: 'Copies of the data', value: String(o.copies), num: o.copies },
    { node: 'standby', label: 'Readable standbys', value: String(o.readers), num: o.readers },
  ]
}

export function dbConfig(ctx: SimContext): ConfigFile[] {
  const s = dbParams(ctx.params)
  const o = dbOutcome(s)
  const name = { single: 'Single-AZ', maz: 'Multi-AZ, one standby', cluster: 'Multi-AZ DB cluster, two readable standbys' }[s.deploy as 'single']
  return [
    { node: 'primary', path: 'deployment', text: `${name}\ncopies: ${o.copies}; readable standbys: ${o.readers}\nfailover: ${o.multi ? `about ${FAILOVER_S[s.deploy]} s` : 'none: restore from backup'}` },
    { node: 'backup', path: 'backups', text: `transaction logs to S3 every ${LOG_INTERVAL_MIN} min\npoint-in-time restore: about ${RESTORE_MIN} min (assumed)\nlatest restorable time: up to ${LOG_INTERVAL_MIN} min ago` },
    { node: 'app', path: 'event', text: `${s.event}: ${o.how}\ndowntime: ${o.downLabel}\nwrites lost: ${o.lostMin ? `up to ${o.lostMin} min` : 'none'}` },
  ]
}
