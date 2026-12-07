import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Ceph RBD on a replicated pool: size, min_size, a rack failure domain and the full ratios ──
//
// Ceph documentation, Squid release (docs.ceph.com/en/squid), as read 2026-12-07:
// - Pools: a typical pool keeps three replicas (size = 3); min_size is "the minimum number of active replicas
//   required for PGs to be active and thus for I/O operations to proceed"; "no object in the data pool will
//   receive I/O if it has fewer than min_size replicas"; setting size 2 or min_size 1 in production risks data
//   loss and should only be done in emergencies, and then only temporarily. osd_pool_default_size 3;
//   osd_pool_default_min_size 0 means size - (size / 2), which is 2 for size 3.
// - Placement group states: undersized = fewer copies than the pool's size; degraded = objects not yet replicated
//   enough times; peered = peered, but cannot serve client I/O because there are fewer copies than min_size
//   ("recovery may occur in this state"); backfill_toofull = backfill waits because the destination OSD is over
//   the backfillfull ratio. Health checks PG_AVAILABILITY, PG_DEGRADED, PG_BACKFILL_FULL, OSD_<crush type>_DOWN.
// - CRUSH map: with a failure domain of rack, each replica is stored in a different rack;
//   ceph osd crush rule create-replicated {name} {root} {failure-domain-type} [{class}].
// - Mon/OSD interaction: mon_osd_down_out_interval 10 minutes before a down OSD is marked out;
//   mon_osd_down_out_subtree_limit rack: when every OSD of a whole rack is down, Ceph does not mark them out
//   automatically; mon_osd_min_in_ratio 0.75.
// - Full ratios: mon_osd_nearfull_ratio 0.85 raises OSD_NEARFULL; mon_osd_backfillfull_ratio 0.90, above which
//   backfills will not start; mon_osd_full_ratio 0.95, above which clients are prevented from writing (OSD_FULL).
// - RBD: images are thin-provisioned and striped over objects in the cluster; rbd_default_order 22, 4 MiB objects.
//
// The example: a volumes pool, size 3, CRUSH failure domain rack, over exactly three racks (A, B, C) of four
// hosts each. Every placement group therefore has one copy in each rack.
// Simplifications, all this example's: PGs and data are spread evenly, so a host holds a quarter of its rack's
// copies and every OSD in the cluster is filled to the same "raw used"; a host failure is in rack A; mark-out happens
// exactly after 10 minutes and the per-OSD mon_osd_min_in_ratio limit is not reached; recovery of a host is placed on
// the three other hosts of rack A (the only rack that may hold that copy), and the projected fill ignores client
// writes during recovery; a lost rack is re-copied nowhere (three racks, one copy each); recovery time, peering, heartbeats and per-OSD imbalance are not modelled; a volume of
// 100 GiB is taken to touch every PG, so any inactive PG stalls it. Host size, 100 TB raw, is this example's.

export type CbcephFail = 'none' | 'host' | 'rack' | 'racks'
export interface CbcephSetup { fail: CbcephFail; minSize: number; fill: number }

export const CBCEPH_SIZE = 3
export const CBCEPH_HOSTS_PER_RACK = 4
/** This example's raw capacity of one host, in TB. */
export const CBCEPH_HOST_TB = 100
export const CBCEPH_NEARFULL = 85
export const CBCEPH_BACKFILLFULL = 90
export const CBCEPH_FULL = 95
export const CBCEPH_DOWN_OUT_MIN = 10
/** This example's volume: 100 GiB in 4 MiB objects. */
export const CBCEPH_OBJECTS = (100 * 1024) / 4

export function cbcephParams(params: Params): CbcephSetup {
  const f = String(p(params, 'fail', 'host'))
  return {
    fail: (f === 'none' || f === 'rack' || f === 'racks' ? f : 'host') as CbcephFail,
    minSize: Number(p(params, 'minSize', 2)),
    fill: Number(p(params, 'fill', 60)),
  }
}

export function cbcephOutcome(s: CbcephSetup) {
  const copiesLeft = s.fail === 'none' ? CBCEPH_SIZE : s.fail === 'racks' ? 1 : 2
  /** Share of PGs that lost a copy: a host holds a quarter of rack A's copies; a rack holds one copy of every PG. */
  const affected = s.fail === 'none' ? 0 : s.fail === 'host' ? 100 / CBCEPH_HOSTS_PER_RACK : 100
  const undersized = affected
  const inactive = copiesLeft < s.minSize ? affected : 0
  const full = s.fill >= CBCEPH_FULL
  // A host's OSDs are marked out after 10 minutes; a whole rack is not (mon_osd_down_out_subtree_limit rack).
  const markedOut = s.fail === 'host'
  const healedFill = s.fail === 'host'
    ? Math.round((s.fill * CBCEPH_HOSTS_PER_RACK / (CBCEPH_HOSTS_PER_RACK - 1)) * 10) / 10
    : s.fill
  const toofull = markedOut && healedFill > CBCEPH_BACKFILLFULL
  const recovery = s.fail === 'none' ? 'not needed'
    : !markedOut ? 'waits for the rack'
    : toofull ? 'stops: backfill_toofull' : 'completes: active+clean'
  // Only a lost host is re-copied: a lost rack is not marked out, and three racks leave no other rack for its copy.
  const recopyTB = s.fail === 'host' ? s.fill * CBCEPH_HOST_TB / 100 : 0
  const io = inactive > 0 ? 'hangs'
    : full ? 'writes blocked: full'
    : copiesLeft === 1 ? 'runs on one copy'
    : undersized > 0 ? 'runs, degraded' : 'runs'
  const checks: string[] = []
  if (s.fail === 'host') checks.push('OSD_HOST_DOWN')
  if (s.fail === 'rack' || s.fail === 'racks') checks.push('OSD_RACK_DOWN')
  if (inactive > 0) checks.push('PG_AVAILABILITY')
  if (undersized > 0) checks.push('PG_DEGRADED')
  if (full) checks.push('OSD_FULL')
  else if (toofull) checks.push('OSD_BACKFILLFULL')
  else if (Math.max(s.fill, markedOut ? healedFill : s.fill) >= CBCEPH_NEARFULL) checks.push('OSD_NEARFULL')
  return {
    ...s, copiesLeft, affected, undersized, inactive, full, markedOut, healedFill, toofull, recovery, recopyTB, io,
    checks, health: checks.length ? checks.join(', ') : 'HEALTH_OK',
    waiting: !markedOut && s.fail !== 'none',
  }
}

const failName: Record<CbcephFail, string> = {
  none: 'nothing fails', host: 'one host in rack A fails', rack: 'all of rack A fails', racks: 'racks A and B fail',
}

type Step = (ctx: SimContext) => void

function cbcephSteps(s: CbcephSetup): Step[] {
  const o = cbcephOutcome(s)
  const normal: Step = (ctx) => {
    ctx.emit({ hops: ['vm', 'mon'], color: COLORS.sync, tag: 'osdmap', back: true, backColor: COLORS.sync, backTag: 'osdmap epoch' })
    ctx.emit({ hops: ['vm', 'ra'], color: COLORS.request, tag: 'write 4 MiB object', delay: 0.3 })
    ctx.emit({ hops: ['ra', 'rb'], color: COLORS.sync, tag: 'replica write', delay: 0.7 })
    ctx.emit({ hops: ['ra', 'rc'], color: COLORS.sync, tag: 'replica write', delay: 0.7 })
    ctx.log('vm', `the volume is ${CBCEPH_OBJECTS} objects of 4 MiB, spread over every PG of the pool`, 'info')
    ctx.log('ra', `pool volumes: size ${CBCEPH_SIZE}, min_size ${s.minSize}, one copy per rack; raw used ${s.fill}%`, 'info')
  }
  const fault: Step = (ctx) => {
    if (s.fail === 'none') {
      ctx.emit({ hops: ['vm', 'ra'], color: COLORS.request, tag: 'write', back: true, backColor: COLORS.hit, backTag: 'ack after 3 copies' })
      ctx.log('mon', 'all PGs active+clean', 'ok')
      return
    }
    ctx.emit({ hops: ['mon', 'ra'], color: COLORS.request, tag: 'OSDs down', dropAt: 1, dropTag: 'no heartbeat' })
    if (s.fail === 'racks') ctx.emit({ hops: ['vm', 'rb'], color: COLORS.request, tag: 'write', dropAt: 1, dropTag: 'rack B down', delay: 0.3 })
    ctx.log('mon', `t=0  ${failName[s.fail]}: ${o.affected}% of PGs lose a copy, ${o.copiesLeft} left`, 'warn')
  }
  const state: Step = (ctx) => {
    if (o.inactive > 0) {
      ctx.emit({ hops: ['vm', 'rc'], color: COLORS.request, tag: 'write', dropAt: 1, dropTag: `peered: ${o.copiesLeft} < min_size ${s.minSize}` })
      ctx.log('mon', `${o.inactive}% of PGs peered, not active: PG_AVAILABILITY`, 'err')
      ctx.log('vm', 'I/O to objects in those PGs waits: the guest sees its disk hang', 'err')
    } else if (o.full) {
      ctx.emit({ hops: ['vm', 'rc'], color: COLORS.request, tag: 'write', dropAt: 1, dropTag: 'OSD_FULL' })
      ctx.log('mon', `raw used ${s.fill}% reaches full_ratio 0.95: the cluster stops serving writes`, 'err')
    } else {
      ctx.emit({ hops: ['vm', 'rc'], color: COLORS.request, tag: 'write', back: true, backColor: COLORS.hit, backTag: `ack, ${o.copiesLeft} copies` })
      if (o.undersized) ctx.log('mon', `${o.undersized}% of PGs active+undersized+degraded`, o.copiesLeft === 1 ? 'err' : 'warn')
      if (o.copiesLeft === 1) ctx.log('vm', 'writes acknowledged with a single copy: one more failure loses them', 'err')
    }
  }
  const recover: Step = (ctx) => {
    if (s.fail === 'none') {
      ctx.emit({ hops: ['ra', 'rb'], color: COLORS.sync, tag: 'replica write' })
      return
    }
    if (o.waiting) {
      ctx.emit({ hops: ['mon', 'ra'], color: COLORS.request, tag: 'mark out?', dropAt: 1, dropTag: 'subtree limit: rack' })
      ctx.log('mon', 'whole rack down: not marked out (mon_osd_down_out_subtree_limit rack), and no fourth rack could take its copies', 'warn')
      ctx.log('mon', 'PGs stay undersized until the rack returns', 'warn')
      return
    }
    ctx.emit({ hops: ['mon', 'ra'], color: COLORS.request, tag: `out after ${CBCEPH_DOWN_OUT_MIN} min` })
    ctx.emit({ hops: ['rb', 'ra'], color: COLORS.sync, tag: `backfill ${o.recopyTB} TB`, delay: 0.4, ...(o.toofull ? { dropAt: 0.9, dropTag: 'backfill_toofull' } : {}) })
    ctx.log('ra', `t=${CBCEPH_DOWN_OUT_MIN} min  OSDs marked out; ${o.recopyTB} TB re-copied to the 3 other hosts of rack A`, 'info')
    if (o.toofull) ctx.log('ra', `rack A would reach ${o.healedFill}%: backfill stops at backfillfull_ratio 0.90, PGs stay degraded`, 'err')
    else ctx.log('ra', `rack A ends at ${o.healedFill}% raw used`, o.healedFill >= CBCEPH_NEARFULL ? 'warn' : 'ok')
  }
  const result: Step = (ctx) => {
    ctx.emit({ hops: ['vm', 'ra'], color: COLORS.request, tag: 'write', ...(o.io === 'hangs' || o.full ? { dropAt: 1, dropTag: o.io } : { back: true, backColor: COLORS.hit, backTag: o.io }) })
    ctx.log('mon', o.health, o.checks.length ? 'warn' : 'ok')
  }
  return [normal, fault, state, recover, result, () => {}]
}

/** One step of the failure and the recovery per cycle, then a pause before it repeats. */
export function cbcephCycle(round: number, ctx: SimContext) {
  const steps = cbcephSteps(cbcephParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function cbcephStats(ctx: SimContext): Stat[] {
  const o = cbcephOutcome(cbcephParams(ctx.params))
  return [
    { node: 'mon', label: 'PGs inactive', value: `${o.inactive}%`, num: o.inactive, tone: o.inactive ? 'bad' : 'good', failure: o.inactive ? 'PGs below min_size' : undefined },
    { node: 'mon', label: 'PGs undersized', value: `${o.undersized}%`, num: o.undersized, tone: o.undersized ? 'neutral' : 'good' },
    { node: 'mon', label: 'Health checks', value: o.health, tone: o.checks.length ? 'bad' : 'good' },
    { node: 'mon', label: 'Marked out after', value: o.markedOut ? `${CBCEPH_DOWN_OUT_MIN} min` : o.fail === 'none' ? 'nothing down' : 'never: whole rack', tone: o.waiting ? 'bad' : 'neutral' },
    { node: 'vm', label: 'VM disk I/O', value: o.io, tone: o.io === 'runs' ? 'good' : o.io === 'runs, degraded' ? 'neutral' : 'bad' },
    { node: 'vm', label: 'Image objects', value: `${CBCEPH_OBJECTS} x 4 MiB`, num: CBCEPH_OBJECTS },
    { node: 'ra', label: 'Rack A fill if healed', value: `${o.healedFill}%`, num: o.healedFill, tone: o.healedFill > CBCEPH_BACKFILLFULL ? 'bad' : o.healedFill >= CBCEPH_NEARFULL ? 'neutral' : 'good' },
    { node: 'ra', label: 'Recovery', value: o.recovery, tone: o.recovery.startsWith('completes') || o.recovery === 'not needed' ? 'good' : 'bad' },
    { node: 'ra', label: 'Data to re-copy', value: `${o.recopyTB} TB`, num: o.recopyTB },
    { node: 'rb', label: 'Copies left', value: String(o.copiesLeft), num: o.copiesLeft, tone: o.copiesLeft === 3 ? 'good' : o.copiesLeft === 1 ? 'bad' : 'neutral' },
    { node: 'rc', label: 'Raw used', value: `${o.fill}%`, num: o.fill, tone: o.full ? 'bad' : o.fill >= CBCEPH_NEARFULL ? 'neutral' : 'good' },
  ]
}

export function cbcephConfig(ctx: SimContext): ConfigFile[] {
  const s = cbcephParams(ctx.params)
  const o = cbcephOutcome(s)
  return [{
    node: 'mon',
    path: 'pool and cluster settings',
    text: [
      'ceph osd crush rule create-replicated by-rack default rack',
      'ceph osd pool set volumes crush_rule by-rack',
      `ceph osd pool set volumes size ${CBCEPH_SIZE}`,
      `ceph osd pool set volumes min_size ${s.minSize}`,
      'mon_osd_down_out_interval = 600',
      'mon_osd_down_out_subtree_limit = rack',
      'nearfull_ratio 0.85, backfillfull_ratio 0.9, full_ratio 0.95',
    ].join('\n'),
  }, {
    node: 'ra',
    path: 'this example',
    text: [
      `3 racks x ${CBCEPH_HOSTS_PER_RACK} hosts x ${CBCEPH_HOST_TB} TB raw, raw used ${s.fill}%`,
      `failure: ${failName[s.fail]}`,
      `copies left in affected PGs: ${o.copiesLeft}; min_size ${s.minSize}: ${o.inactive ? `${o.inactive}% of PGs inactive` : 'I/O continues'}`,
      `recovery: ${o.recovery}${o.markedOut ? `, rack A at ${o.healedFill}% if healed` : ''}`,
    ].join('\n'),
  }]
}
