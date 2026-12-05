import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Zonal, regional and multi-regional resources: what an outage takes with it ──
//
// Compute Engine docs ("Global, regional, and zonal resources", "Regions and zones") and "Geography and regions":
// every Compute Engine resource is global, regional or zonal. A zonal resource (a VM, a zonal disk, a zonal managed
// instance group) lives in one zone, and a zone should be treated as a single failure domain; a regional resource (a
// regional MIG, a regional disk, a subnet, a regional static IP address) is usable only inside its region; a global
// resource (an image, a VPC network, the global address of a global load balancer) is usable from any region.
// "About regional MIGs": by default a regional MIG spreads its VMs evenly across three zones (target distribution
// shape EVEN: per-zone counts differ by at most 1); when a zone fails the VMs in the other zones keep serving and,
// unless autoscaling is configured, the MIG adds none. "About synchronous disk replication": a regional Persistent
// Disk replicates synchronously between two zones of one region, and after a zonal outage it can be force-attached
// to a VM in the other zone in under a minute; a zonal disk cannot be force-attached. Cloud Storage "Data
// availability and durability": a dual-region bucket stores objects in both regions, replicating asynchronously
// (99.9% of new objects within a target of one hour, all within 12 hours), and keeps serving replicated data
// through a regional outage with no change of storage path. Cloud Load Balancing overview: a global load balancer
// fronts backends in several regions on one anycast IP address and fails over between them.
//
// This example's service: 6 web VMs per managed instance group in europe-west1 (zones b, c, d) and, when chosen, a
// second group of 6 in europe-west3, behind a global external Application Load Balancer; its data is on a zonal
// disk in europe-west1-b, on a regional disk with replicas in zones b and c, or in a dual-region bucket
// (europe-west1 + europe-west3). Simplifications: capacity is not modelled (any running VM can answer); a failover
// by force-attach is shown as already done, although you or your own control plane must trigger it; the dual-region
// bucket is counted as one copy per region; an outage takes the whole zone or region at once.

export type GzoneScope = 'zonal' | 'regional' | 'multi'
export type GzoneOutage = 'none' | 'zone' | 'region'
export interface GzoneSetup { vms: GzoneScope; data: GzoneScope; outage: GzoneOutage }

export const GZONE_SIZE = 6
export const GZONE_REGION = 'europe-west1'
export const GZONE_ZONES = ['europe-west1-b', 'europe-west1-c', 'europe-west1-d']
export const GZONE_REGION2 = 'europe-west3'

export function gzoneParams(params: Params): GzoneSetup {
  return {
    vms: String(p(params, 'vms', 'regional')) as GzoneScope,
    data: String(p(params, 'data', 'zonal')) as GzoneScope,
    outage: String(p(params, 'outage', 'zone')) as GzoneOutage,
  }
}

/** Target distribution shape EVEN: the number of VMs does not differ by more than 1 between any two zones. */
export function gzoneEven(size: number, zones: number): number[] {
  const base = Math.floor(size / zones)
  return Array.from({ length: zones }, (_, i) => base + (i < size % zones ? 1 : 0))
}

export function gzoneOutcome(s: GzoneSetup) {
  const even = gzoneEven(GZONE_SIZE, GZONE_ZONES.length)
  // where the web VMs are: zone b, zones c and d, the second region
  const inB = s.vms === 'zonal' ? GZONE_SIZE : even[0]
  const inCD = s.vms === 'zonal' ? 0 : even[1] + even[2]
  const inR2 = s.vms === 'multi' ? GZONE_SIZE : 0
  const total = inB + inCD + inR2
  const lost = s.outage === 'zone' ? inB : s.outage === 'region' ? inB + inCD : 0
  const running = total - lost
  // where the data is: one zone, two zones of one region, or two regions
  const copies = s.data === 'zonal' ? 1 : 2
  const unit = s.data === 'multi' ? 'regions' : copies === 1 ? 'zone' : 'zones'
  const copiesLost = s.outage === 'none' ? 0 : s.data === 'multi' ? (s.outage === 'region' ? 1 : 0) : s.outage === 'region' ? copies : 1
  const reachable = copies - copiesLost
  const failover = s.data === 'regional' && s.outage === 'zone'
  const state = running === 0 ? 'down' : reachable === 0 ? 'no data' : failover ? 'failover' : 'serving'
  return {
    inB, inCD, inR2, total, lost, running,
    copies, unit, reachable, failover, state,
    answered: state === 'down' || state === 'no data' ? 0 : 100,
    // writes that the surviving copy might not have yet: only the asynchronously replicated bucket has any
    lagging: s.data === 'multi' && s.outage === 'region',
  }
}

const SERVICE: Record<string, string> = {
  serving: 'serving',
  failover: 'serving after force-attach',
  'no data': 'errors: data unreachable',
  down: 'down: no VMs running',
}

function dataHere(s: GzoneSetup) {
  const zoneDown = s.outage !== 'none'
  const regionDown = s.outage === 'region'
  const b = s.data === 'zonal' ? 'zonal disk' : s.data === 'regional' ? 'disk replica 1 of 2' : 'bucket, across zones'
  const c = s.data === 'zonal' ? 'none' : s.data === 'regional' ? (s.outage === 'zone' ? 'replica 2, force-attached' : 'disk replica 2 of 2') : 'bucket, across zones'
  const r2 = s.data === 'multi' ? 'bucket, second region' : 'none'
  return {
    b: zoneDown ? 'unreachable' : b,
    c: c === 'none' ? c : regionDown ? 'unreachable' : c,
    r2,
  }
}

/** Each cycle: one round of requests through the load balancer, a round of data traffic, then a pause. */
export function gzoneCycle(round: number, ctx: SimContext) {
  const s = gzoneParams(ctx.params)
  const o = gzoneOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  const bDown = s.outage !== 'none'
  const cdDown = s.outage === 'region'
  const ok = o.answered === 100
  if (turn === 0) {
    ctx.emit({ hops: ['users', 'lb'], color: COLORS.request, tag: 'requests' })
    const send = (id: string, count: number, down: boolean, delay: number) => {
      if (!count) return
      if (down) ctx.emit({ hops: ['lb', id], color: COLORS.error, dropAt: 1, dropTag: `${count} VMs unreachable`, delay })
      else ctx.emit({ hops: ['lb', id], color: ok ? COLORS.request : COLORS.miss, tag: `${count} VMs`, back: true, backColor: ok ? COLORS.hit : COLORS.error, backTag: ok ? '200 OK' : 'error: no data', delay })
    }
    send('zb', o.inB, bDown, 0.4)
    send('zc', o.inCD, cdDown, 0.5)
    send('r2', o.inR2, false, 0.6)
    if (!ok) ctx.emit({ hops: ['lb', 'users'], color: COLORS.error, tag: o.state === 'down' ? 'no healthy backends' : 'errors: no data', reply: true, delay: 1.3 })
    ctx.log('lb', `${o.running} of ${o.total} VMs running${s.outage === 'none' ? '' : s.outage === 'zone' ? `; ${GZONE_ZONES[0]} is down` : `; region ${GZONE_REGION} is down`}`, o.running === 0 ? 'err' : o.lost ? 'warn' : 'ok')
    ctx.log('users', `service: ${SERVICE[o.state]}`, ok ? 'ok' : 'err')
  } else {
    if (s.data === 'zonal') {
      if (bDown) {
        if (o.inCD && !cdDown) ctx.emit({ hops: ['zc', 'zb'], color: COLORS.error, dropAt: 1, dropTag: 'disk unreachable' })
        if (o.inR2) ctx.emit({ hops: ['r2', 'zb'], color: COLORS.error, dropAt: 1, dropTag: 'disk unreachable', delay: 0.2 })
        ctx.log('zb', `zonal disk in ${GZONE_ZONES[0]}: unreachable until the zone returns; it cannot be force-attached elsewhere`, 'err')
      } else {
        if (o.inCD) ctx.emit({ hops: ['zc', 'zb'], color: COLORS.request, tag: 'read, write', back: true, backColor: COLORS.hit })
        if (o.inR2) ctx.emit({ hops: ['r2', 'zb'], color: COLORS.request, tag: 'read, write', back: true, backColor: COLORS.hit, delay: 0.2 })
        ctx.log('zb', `zonal disk attached to the data VM in ${GZONE_ZONES[0]}: one copy, one zone`, 'info')
      }
    } else if (s.data === 'regional') {
      if (cdDown) {
        if (o.inR2) ctx.emit({ hops: ['r2', 'zc'], color: COLORS.error, dropAt: 1, dropTag: 'both replicas down' })
        ctx.log('zc', `regional disk: both replicas are in ${GZONE_REGION}; unavailable until the region returns`, 'err')
      } else if (bDown) {
        if (o.inR2) ctx.emit({ hops: ['r2', 'zc'], color: COLORS.request, tag: 'read, write', back: true, backColor: COLORS.hit })
        ctx.emit({ hops: ['zc', 'zb'], color: COLORS.sync, dropAt: 1, dropTag: 'replica out of sync' })
        ctx.log('zc', `regional disk force-attached to the standby VM in ${GZONE_ZONES[1]}; status degraded until zone b returns`, 'warn')
      } else {
        if (o.inCD) ctx.emit({ hops: ['zc', 'zb'], color: COLORS.request, tag: 'read, write', back: true, backColor: COLORS.hit })
        if (o.inR2) ctx.emit({ hops: ['r2', 'zb'], color: COLORS.request, tag: 'read, write', back: true, backColor: COLORS.hit, delay: 0.2 })
        ctx.emit({ hops: ['zb', 'zc'], color: COLORS.sync, tag: 'synchronous replica', delay: 0.5 })
        ctx.log('zb', 'regional disk: each write is acknowledged once both zonal replicas have it', 'info')
      }
    } else {
      if (cdDown) {
        ctx.emit({ hops: ['r2', 'zc'], color: COLORS.sync, dropAt: 1, dropTag: 'replication paused' })
        ctx.log('r2', 'dual-region bucket: serving every replicated object from europe-west3; unreplicated writes wait for europe-west1', 'warn')
      } else {
        ctx.emit({ hops: ['zc', 'r2'], color: COLORS.sync, tag: 'asynchronous replication' })
        ctx.log('r2', 'dual-region bucket: objects stored in both regions; 99.9% of new objects replicate within a target of one hour', 'info')
      }
    }
  }
  return 1.3
}

export function gzoneStats(ctx: SimContext): Stat[] {
  const s = gzoneParams(ctx.params)
  const o = gzoneOutcome(s)
  const d = dataHere(s)
  const bDown = s.outage !== 'none'
  const cdDown = s.outage === 'region'
  const vms = (count: number, down: boolean) => (count === 0 ? 'none' : down ? `${count} unreachable` : `${count} running`)
  const tone = (value: string): Stat['tone'] => (value === 'unreachable' || value.endsWith('unreachable') ? 'bad' : value === 'none' ? 'neutral' : 'good')
  return [
    { node: 'lb', label: 'VMs running', value: `${o.running} of ${o.total}`, num: o.running, tone: o.running === 0 ? 'bad' : o.lost ? 'neutral' : 'good', failure: s.outage === 'zone' ? `Zone ${GZONE_ZONES[0]} down` : s.outage === 'region' ? `Region ${GZONE_REGION} down` : undefined },
    { node: 'lb', label: 'Data copies reachable', value: `${o.reachable} of ${o.copies} ${o.unit}`, num: o.reachable, tone: o.reachable === 0 ? 'bad' : o.reachable < o.copies ? 'neutral' : 'good' },
    { node: 'users', label: 'Requests answered', value: `${o.answered}%`, num: o.answered, tone: o.answered ? 'good' : 'bad' },
    { node: 'users', label: 'Service', value: SERVICE[o.state], tone: o.answered ? 'good' : 'bad' },
    { node: 'zb', label: 'VMs in zone b', value: vms(o.inB, bDown), num: bDown ? 0 : o.inB, tone: tone(vms(o.inB, bDown)) },
    { node: 'zb', label: 'Data in zone b', value: d.b, tone: tone(d.b) },
    { node: 'zc', label: 'VMs in zones c and d', value: vms(o.inCD, cdDown), num: cdDown ? 0 : o.inCD, tone: tone(vms(o.inCD, cdDown)) },
    { node: 'zc', label: 'Data in zones c and d', value: d.c, tone: tone(d.c) },
    { node: 'r2', label: 'VMs in second region', value: vms(o.inR2, false), num: o.inR2, tone: tone(vms(o.inR2, false)) },
    { node: 'r2', label: 'Data in second region', value: d.r2, tone: tone(d.r2) },
  ]
}

export function gzoneConfig(ctx: SimContext): ConfigFile[] {
  const s = gzoneParams(ctx.params)
  const o = gzoneOutcome(s)
  const even = gzoneEven(GZONE_SIZE, GZONE_ZONES.length).join(' / ')
  const group = (name: string, region: string) => `gcloud compute instance-groups managed create ${name} \\\n  --template web-template --size ${GZONE_SIZE} \\\n  --region ${region}`
  const vms = s.vms === 'zonal'
    ? `gcloud compute instance-groups managed create web \\\n  --template web-template --size ${GZONE_SIZE} \\\n  --zone ${GZONE_ZONES[0]}\n# zonal MIG: all ${GZONE_SIZE} VMs in one zone`
    : s.vms === 'regional'
      ? `${group('web', GZONE_REGION)}\n# regional MIG: 3 zones by default, shape EVEN: ${even}`
      : `${group('web-west1', GZONE_REGION)}\n${group('web-west3', GZONE_REGION2)}\n# two regional MIGs, EVEN ${even} each,\n# both backends of one global load balancer`
  const data = s.data === 'zonal'
    ? `gcloud compute disks create data \\\n  --size 200GB --zone ${GZONE_ZONES[0]}\n# zonal disk: one zone, attaches only to VMs there`
    : s.data === 'regional'
      ? `gcloud compute disks create data --size 200GB \\\n  --region ${GZONE_REGION} \\\n  --replica-zones ${GZONE_ZONES[0]},${GZONE_ZONES[1]}\n# regional disk: synchronous replicas in two zones`
      : `gcloud storage buckets create gs://example-data \\\n  --location=EU \\\n  --placement=EUROPE-WEST1,EUROPE-WEST3\n# dual-region bucket: asynchronous, two regions`
  const outage = s.outage === 'none' ? 'no outage' : s.outage === 'zone' ? `zone ${GZONE_ZONES[0]} is down` : `region ${GZONE_REGION} is down`
  return [
    { node: 'lb', path: 'web VMs', text: vms },
    { node: 'zb', path: 'data', text: data },
    { node: 'users', path: 'this example', text: `${outage}\nVMs running: ${o.running} of ${o.total}\ndata copies reachable: ${o.reachable} of ${o.copies} ${o.unit}\nservice: ${SERVICE[o.state]}${o.lagging ? '\nwrites not yet replicated wait for europe-west1' : ''}` },
  ]
}
