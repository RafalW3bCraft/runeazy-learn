import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── What is left of an RDS or Aurora database after a failure ──
//
// Amazon RDS User Guide: a Multi-AZ DB instance deployment keeps a synchronous standby replica in a different
// Availability Zone; the standby cannot serve reads. On a failure RDS switches to it and changes the DB instance's
// DNS record, typically in 60-120 seconds. A read replica is updated asynchronously and has to be promoted by you,
// which can take several minutes or longer. For a Single-AZ DB instance AWS's deployment comparison and the RDS
// FAQs say a user-initiated point-in-time restore is required: it can take several hours, and updates after the
// latest restorable time, typically within the last 5 minutes, are not available.
// Amazon Aurora User Guide: a cluster volume keeps copies of the data in three Availability Zones, written
// synchronously to six storage nodes, whatever the number of DB instances. With an Aurora Replica, service is
// typically restored in less than 60 seconds; without one the primary is recreated in the same AZ, typically in
// under 10 minutes, and after an AZ outage you create a DB instance in another AZ yourself.
// AWS Database Blog ("quorums and correlated failure") and the Aurora FAQs: six copies, two in each AZ, a write
// quorum of 4 and a read quorum of 3, so the volume stays writable after losing an AZ and loses no data after an AZ
// plus one more copy.
// Simplifications: a failed RDS DB instance is counted as lost together with its own storage volume, the case the
// AWS comparison describes; "AZ + 1 copy" takes one more of the deployment's own synchronous copies in another AZ;
// a read replica's asynchronous copy is not counted in the copies and always survives; with 3 of 6 Aurora copies
// writes are shown as waiting for Aurora to repair a copy, for which AWS documents no duration.

export interface RdsSetup { deploy: string; fails: string; replica: boolean }

export const RDS_DEPLOY: Record<string, { name: string; copies: number; perAz: number; write: number; read: number }> = {
  single: { name: 'RDS Single-AZ DB instance', copies: 1, perAz: 1, write: 1, read: 1 },
  multiaz: { name: 'RDS Multi-AZ DB instance', copies: 2, perAz: 1, write: 1, read: 1 },
  aurora: { name: 'Aurora DB cluster', copies: 6, perAz: 2, write: 4, read: 3 },
}
const FAILS: Record<string, string> = { instance: 'the primary DB instance', az: "the primary's Availability Zone", az1: "the primary's Availability Zone and 1 more copy" }

export function rdsParams(params: Params): RdsSetup {
  return { deploy: String(p(params, 'deploy', 'single')), fails: String(p(params, 'fails', 'az')), replica: Boolean(p(params, 'replica', false)) }
}

export function rdsOutcome(s: RdsSetup) {
  const d = RDS_DEPLOY[s.deploy] ?? RDS_DEPLOY.single
  const aurora = s.deploy === 'aurora'
  // An Aurora DB instance holds no data; an RDS DB instance fails together with its own volume in this model.
  const lost = s.fails === 'instance' ? (aurora ? 0 : 1) : Math.min(d.copies, d.perAz + (s.fails === 'az1' ? 1 : 0))
  const left = d.copies - lost
  const writable = left >= d.write
  const readable = left >= d.read
  const standby = s.deploy === 'multiaz' && left > 0 ? 1 : 0
  const instances = standby + (s.replica ? 1 : 0)
  const path = aurora
    ? s.replica ? 'failover' : s.fails === 'instance' ? 'recreate' : 'create'
    : standby ? 'failover' : s.replica ? 'promote' : 'restore'
  const automatic = path === 'failover' || path === 'recreate'
  // The upper end of the typical time AWS documents for the automatic paths, in seconds; null when you must act
  // or when writes also wait for a storage repair.
  const seconds = path === 'failover' ? (aurora ? (writable ? 60 : null) : 120) : path === 'recreate' ? 600 : null
  const recovery = { failover: 'automatic failover', recreate: 'new primary, same AZ', create: 'you add an instance', promote: 'promote the replica', restore: 'point-in-time restore' }[path]
  const back = path === 'restore' ? 'several hours'
    : path === 'promote' ? 'minutes or longer'
    : path === 'create' ? 'after you add one'
    : path === 'recreate' ? 'under 10 min'
    : !aurora ? '60 to 120 s'
    : writable ? 'under 60 s' : 'after storage repair'
  return {
    copies: d.copies, lost, left, write: d.write, read: d.read, writable, readable, standby, instances, path, automatic, seconds, recovery, back,
    waitsForRepair: aurora && !writable,
    writesLost: path === 'restore' ? 'up to 5 min' : path === 'promote' ? 'replica lag' : 'none',
    endpoint: path === 'promote' || path === 'restore' ? 'you repoint the app' : 'moves by itself',
  }
}

/** Each cycle: normal writes, the failure, the recovery this deployment has, then a pause. */
export function rdsCycle(round: number, ctx: SimContext) {
  const s = rdsParams(ctx.params)
  const o = rdsOutcome(s)
  const aurora = s.deploy === 'aurora'
  const turn = round % 4
  if (turn === 3) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['app', 'endpoint', 'primary'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['primary', 'copies'], color: COLORS.sync, tag: aurora ? '6 copies, 4 must ack' : s.deploy === 'multiaz' ? '2 volumes, 2 AZs' : '1 volume, 1 AZ', delay: 0.5 })
    if (s.deploy === 'multiaz') ctx.emit({ hops: ['primary', 'standby'], color: COLORS.sync, tag: 'synchronous', delay: 0.5 })
    else if (s.replica && !aurora) ctx.emit({ hops: ['primary', 'standby'], color: COLORS.sync, tag: 'asynchronous', delay: 0.9 })
    ctx.log('primary', `${(RDS_DEPLOY[s.deploy] ?? RDS_DEPLOY.single).name}: ${o.copies} ${o.copies > 1 ? 'copies' : 'copy'} of the data${aurora ? ' in 3 AZs' : s.deploy === 'multiaz' ? ' in 2 AZs' : ' in 1 AZ'}`, 'info')
  } else if (turn === 1) {
    ctx.emit({ hops: ['app', 'endpoint', 'primary'], color: COLORS.request, tag: 'COMMIT', dropAt: 2, dropTag: 'no primary' })
    ctx.log('primary', `failure: ${FAILS[s.fails] ?? FAILS.az}; ${o.left} of ${o.copies} ${o.copies > 1 ? 'copies' : 'copy'} left`, 'err')
  } else {
    if (o.path === 'failover') {
      ctx.emit({ hops: ['endpoint', 'standby'], color: COLORS.sync, tag: aurora ? 'cluster endpoint moves' : 'DNS record moves' })
      if (o.waitsForRepair) ctx.emit({ hops: ['standby', 'copies'], color: COLORS.miss, tag: '3 of 6: writes wait', delay: 0.6 })
      else ctx.emit({ hops: ['app', 'endpoint', 'standby'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit, delay: 0.7 })
      ctx.log('standby', aurora ? `Aurora Replica promoted, typically in under 60 s${o.waitsForRepair ? '; writes wait for a 4th copy' : ''}` : 'Multi-AZ instance failover completed, typically in 60-120 s', o.waitsForRepair ? 'warn' : 'ok')
    } else if (o.path === 'recreate') {
      ctx.emit({ hops: ['endpoint', 'primary'], color: COLORS.miss, tag: 'new primary, same AZ' })
      ctx.emit({ hops: ['primary', 'copies'], color: COLORS.sync, tag: '6 of 6 copies', delay: 0.6 })
      ctx.log('primary', 'no Aurora Replica: primary recreated in the same AZ, typically in under 10 min', 'warn')
    } else if (o.path === 'create') {
      ctx.emit({ hops: ['standby', 'copies'], color: COLORS.miss, tag: `${o.left} of 6 copies wait` })
      ctx.log('standby', `no DB instance outside the failed AZ: create one yourself; the data is safe${o.waitsForRepair ? ', writes also wait for a 4th copy' : ''}`, 'err')
    } else if (o.path === 'promote') {
      ctx.emit({ hops: ['endpoint', 'standby'], color: COLORS.miss, tag: 'promote, then repoint' })
      ctx.log('standby', 'promote-read-replica by hand: several minutes or longer; writes not yet replicated are gone', 'warn')
    } else {
      ctx.emit({ hops: ['app', 'endpoint'], color: COLORS.request, tag: 'COMMIT', dropAt: 1, dropTag: 'no standby' })
      ctx.log('endpoint', 'no standby: restore-db-instance-to-point-in-time into a new DB instance; can take hours', 'err')
    }
  }
  return 1.3
}

export function rdsStats(ctx: SimContext): Stat[] {
  const s = rdsParams(ctx.params)
  const o = rdsOutcome(s)
  return [
    { node: 'copies', label: 'Copies left', value: `${o.left} of ${o.copies}`, num: o.left, tone: o.writable ? 'good' : 'bad' },
    { node: 'copies', label: 'Needed for writes', value: String(o.write), num: o.write },
    { node: 'standby', label: 'Instances left', value: String(o.instances), num: o.instances, tone: o.instances ? 'good' : 'bad' },
    { node: 'primary', label: 'Recovery', value: o.recovery, tone: o.automatic ? 'good' : 'bad' },
    { node: 'primary', label: 'Writes back in', value: o.back, tone: o.automatic && !o.waitsForRepair ? 'good' : 'bad' },
    { node: 'endpoint', label: 'Endpoint', value: o.endpoint, tone: o.endpoint === 'moves by itself' ? 'good' : 'bad' },
    { node: 'app', label: 'Recent writes lost', value: o.writesLost, tone: o.writesLost === 'none' ? 'good' : 'bad' },
  ]
}

export function rdsConfig(ctx: SimContext): ConfigFile[] {
  const s = rdsParams(ctx.params)
  const o = rdsOutcome(s)
  const d = RDS_DEPLOY[s.deploy] ?? RDS_DEPLOY.single
  const layout = s.deploy === 'aurora'
    ? `cluster volume: 6 copies, 2 in each of 3 AZs\nwrite quorum 4, read quorum 3\nDB instances: writer${s.replica ? ' + Aurora Replica in another AZ' : ' only'}`
    : s.deploy === 'multiaz'
      ? `primary + synchronous standby in another AZ\n2 volumes, 2 AZs; the standby serves no reads${s.replica ? '\nread replica in a third AZ (asynchronous)' : ''}`
      : `1 DB instance, 1 volume, 1 AZ; no standby${s.replica ? '\nread replica in another AZ (asynchronous)' : ''}`
  return [
    { node: 'primary', path: 'deployment', text: `${d.name}\n${layout}` },
    { node: 'copies', path: 'this example', text: `fails: ${FAILS[s.fails] ?? FAILS.az}\ncopies: ${o.copies} - ${o.lost} = ${o.left} left\nwrites need ${o.write}, reads need ${o.read}\nrecovery: ${o.recovery} (${o.back})` },
  ]
}
