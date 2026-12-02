import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Regions and availability zones: what survives when one zone, or the whole region, goes dark ──
//
// A teaching model of one service in one region with three zones. A regional load balancer spreads requests over
// app instances placed round-robin in the zones the service uses. Every request writes to a database of three
// replicas that commits only when a majority (two) have the write. A failure control takes a zone, or the
// region, away. Instance capacity and demand are illustrative constants; the placement, quorum and
// over-provisioning arithmetic is exact.

export type DbPlacement = 'spread' | 'two-zones' | 'one-zone'
export type Failure = 'none' | 'zone-a' | 'zone-b' | 'region'
export const ZONES = ['a', 'b', 'c'] as const
/** Requests a second one app instance serves at the load it was tested to (teaching constant). */
export const PER_INSTANCE = 100
/** Requests a second the service must serve (teaching constant). */
export const DEMAND = 600
/** Instances needed with nothing failed. */
export const NEEDED = DEMAND / PER_INSTANCE
export const REPLICAS = 3
/** A write commits once a majority of the replicas have it. */
export const QUORUM = Math.floor(REPLICAS / 2) + 1

export interface RegionSetup { zones: number; instances: number; db: DbPlacement; fail: Failure }

/** App instances per zone [a, b, c]: round-robin over the first `zones` zones, so any extra lands in zone A first. */
export function placeInstances(instances: number, zones: number): number[] {
  const used = Math.max(1, Math.min(3, Math.round(zones)))
  const out = [0, 0, 0]
  for (let k = 0; k < instances; k++) out[k % used]++
  return out
}

/** Database replicas per zone [a, b, c]. */
export function placeReplicas(db: DbPlacement): number[] {
  return db === 'spread' ? [1, 1, 1] : db === 'two-zones' ? [2, 1, 0] : [3, 0, 0]
}

/** Which zones [a, b, c] are down. A regional failure takes every zone. */
export function zonesDown(fail: Failure): boolean[] {
  if (fail === 'region') return [true, true, true]
  return ZONES.map((z) => fail === `zone-${z}`)
}

/** Instances needed so that losing any one of `zones` zones leaves enough: the static-stability rule. */
export function staticallyStable(zones: number): number {
  if (zones <= 1) return Infinity
  return Math.ceil(NEEDED / (zones - 1)) * zones
}

export function outcome(setup: RegionSetup) {
  const perZone = placeInstances(setup.instances, setup.zones)
  const replicas = placeReplicas(setup.db)
  const down = zonesDown(setup.fail)
  const instancesLeft = perZone.reduce((sum, n, i) => sum + (down[i] ? 0 : n), 0)
  const replicasLeft = replicas.reduce((sum, n, i) => sum + (down[i] ? 0 : n), 0)
  const quorum = replicasLeft >= QUORUM
  const capacity = instancesLeft * PER_INSTANCE
  // Requests the instances can take; without a write quorum none of them can commit.
  const accepted = Math.min(DEMAND, capacity)
  const served = quorum ? accepted : 0
  const failedPct = Math.round(((DEMAND - served) / DEMAND) * 100)
  const loadPct = instancesLeft ? Math.round((accepted / capacity) * 100) : 0
  const service: 'up' | 'degraded' | 'down' = served === 0 ? 'down' : served < DEMAND ? 'degraded' : 'up'
  return {
    perZone, replicas, down, instancesLeft, replicasLeft, quorum, capacity, served, failedPct, loadPct, service,
    provisionedPct: Math.round((setup.instances / NEEDED) * 100),
    stableAt: staticallyStable(Math.max(1, Math.min(3, Math.round(setup.zones)))),
  }
}

export function regionParams(params: Params): RegionSetup {
  return {
    zones: Number(p(params, 'zones', 3)),
    instances: Number(p(params, 'instances', 6)),
    db: p(params, 'db', 'spread') as DbPlacement,
    fail: p(params, 'fail', 'none') as Failure,
  }
}

const zoneNode = (i: number) => `z${ZONES[i]}`
const ZONE_NAME = ['Zone A', 'Zone B', 'Zone C']

export function regionCycle(round: number, ctx: SimContext) {
  const setup = regionParams(ctx.params)
  const run = outcome(setup)
  // A health check goes to each zone that has instances: a dead zone stops answering and the balancer drops it.
  if (round % 4 === 3) {
    run.perZone.forEach((n, i) => {
      if (!n) return
      const dead = run.down[i]
      ctx.emit({ hops: ['lb', zoneNode(i)], color: dead ? COLORS.error : COLORS.sync, tag: 'GET /health', ...(dead ? { dropAt: 1, dropTag: 'no answer' } : { back: true, backColor: COLORS.hit, backTag: '200' }) })
    })
    const gone = run.perZone.map((n, i) => (n && run.down[i] ? ZONE_NAME[i] : '')).filter(Boolean)
    ctx.log('lb', gone.length ? `health checks failing in ${gone.join(', ')}: targets marked unhealthy, traffic sent to the rest` : 'all targets healthy', gone.length ? 'warn' : 'ok')
    return 2
  }
  ctx.emit({ hops: ['users', 'lb'], color: COLORS.request, tag: `${DEMAND} req/s` })
  if (!run.instancesLeft) {
    ctx.emit({ hops: ['users', 'lb'], color: COLORS.error, tag: 'request', delay: 0.4, dropAt: 1, dropTag: '503: no healthy target' })
    ctx.log('lb', 'no healthy targets in any zone: every request fails', 'err')
    if (setup.fail === 'region') ctx.log('dr', 'zones do not protect against a regional outage: only a copy in another region can take over', 'warn')
    return 2.4
  }
  let delay = 1
  run.perZone.forEach((n, i) => {
    if (!n || run.down[i]) return
    const zone = zoneNode(i)
    ctx.emit({ hops: ['lb', zone], color: COLORS.request, tag: `${n} instance${n === 1 ? '' : 's'}`, delay })
    ctx.emit({ hops: [zone, 'db'], color: run.quorum ? COLORS.write : COLORS.error, tag: 'write', delay: delay + 1.2, ...(run.quorum ? { back: true, backColor: COLORS.hit, backTag: 'committed' } : { dropAt: 1, dropTag: 'no quorum' }) })
    delay += 0.35
  })
  if (run.served > 0 && run.served < DEMAND) {
    ctx.emit({ hops: ['users', 'lb'], color: COLORS.error, tag: 'over capacity', delay: 0.6, dropAt: 1, dropTag: '503' })
    ctx.log('lb', `${run.capacity} req/s of capacity left for ${DEMAND} req/s: ${run.failedPct}% of requests get 503`, 'warn')
  } else if (run.served === DEMAND) {
    ctx.log('lb', `${run.instancesLeft} healthy instances at ${run.loadPct}% of tested load serve all ${DEMAND} req/s`, run.loadPct >= 100 ? 'warn' : 'ok')
  }
  ctx.log('db', run.quorum
    ? `write committed on ${QUORUM} of ${REPLICAS} replicas (${run.replicasLeft} reachable)`
    : `only ${run.replicasLeft} of ${REPLICAS} replicas reachable: no majority, writes cannot commit`, run.quorum ? 'ok' : 'err')
  return delay + 2.2
}

export function regionStats(ctx: SimContext): Stat[] {
  const setup = regionParams(ctx.params)
  const run = outcome(setup)
  const zoneStats: Stat[] = run.perZone.map((n, i) => ({
    node: zoneNode(i),
    label: ZONE_NAME[i],
    value: run.down[i] ? 'down' : `${n} app, ${run.replicas[i]} db`,
    num: run.down[i] ? 0 : n,
    tone: run.down[i] ? 'bad' : 'neutral',
  }))
  return [
    { node: 'lb', label: 'Capacity left', value: `${run.capacity} of ${DEMAND} req/s`, num: run.capacity, tone: run.capacity >= DEMAND ? 'good' : 'bad' },
    { node: 'lb', label: 'Requests failed', value: `${run.failedPct}%`, num: run.failedPct, tone: run.failedPct ? 'bad' : 'good' },
    { node: 'users', label: 'Service', value: run.service, num: run.service === 'up' ? 2 : run.service === 'degraded' ? 1 : 0, tone: run.service === 'up' ? 'good' : 'bad', ...(run.service === 'up' ? {} : { failure: run.quorum ? `${run.failedPct}% of requests fail` : 'database lost its write quorum' }) },
    ...zoneStats,
    { node: 'db', label: 'Replicas left', value: `${run.replicasLeft} of ${REPLICAS}`, num: run.replicasLeft },
    { node: 'db', label: 'Write quorum', value: run.quorum ? 'kept' : 'lost', num: run.quorum ? 1 : 0, tone: run.quorum ? 'good' : 'bad' },
    // Fleet-wide numbers sit on the balancer, which sees every instance.
    { node: 'lb', label: 'Load per instance', value: `${run.loadPct}%`, num: run.loadPct },
    { node: 'lb', label: 'Provisioned', value: `${run.provisionedPct}% of need`, num: run.provisionedPct },
  ]
}

export function regionConfig(ctx: SimContext): ConfigFile[] {
  const setup = regionParams(ctx.params)
  const run = outcome(setup)
  const used = Math.max(1, Math.min(3, Math.round(setup.zones)))
  const rows = run.perZone.map((n, i) => `${ZONE_NAME[i]}: ${String(n).padStart(2)} app, ${run.replicas[i]} db${run.down[i] ? '   DOWN' : ''}`)
  return [
    { node: 'lb', path: 'placement (round-robin over zones used)', text: `${rows.join('\n')}\nzones used: ${used}  instances: ${setup.instances}` },
    { node: 'lb', path: 'capacity plan (static stability)', text: `demand: ${DEMAND} req/s, ${PER_INSTANCE} per instance -> need ${NEEDED}\nsurvive one zone of ${used}: ${used > 1 ? `ceil(${NEEDED} / ${used - 1}) x ${used} = ${run.stableAt}` : 'impossible with one zone'}\nprovisioned: ${setup.instances} (${run.provisionedPct}% of need)\nwith ${setup.fail === 'none' ? 'nothing' : setup.fail} down: ${run.capacity} req/s left` },
    { node: 'db', path: 'replica set', text: `replicas: ${REPLICAS}, write quorum: ${QUORUM}\nplacement: ${run.replicas.map((n, i) => `${ZONE_NAME[i]} ${n}`).join(', ')}\nreachable: ${run.replicasLeft}  ->  writes ${run.quorum ? 'commit' : 'cannot commit'}` },
  ]
}
