import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Nonzonal, zonal, availability set or across zones: where Azure VMs run and what a failure takes ──
//
// "What are availability zones?" (Azure reliability docs): an availability zone is a group of one or more physically
// separate datacenters within a region, with independent power, cooling and networking; zones also protect against
// smaller failures such as a server rack. A zonal resource is deployed to a single zone you select and is not
// resilient to that zone's outage by itself; a resource is resilient to a zone failure as long as it uses two or more
// zones; a resource not configured for zones is nonzonal (regional), Azure might place it in any zone, and it could
// be down in any zone's outage. Logical zone numbers map to physical zones per subscription.
// "Reliability in Virtual Machines" and "Availability options for Azure Virtual Machines": a zonal VM is pinned to one
// zone and stays down until that zone recovers; there is no insight into which zone a regional VM is in. "Availability
// sets overview": an availability set spreads VMs over fault domains (VMs sharing a power source and network switch)
// and update domains; up to 3 fault domains and 20 update domains, fixed at creation; with five update domains the
// sixth VM shares the first VM's update domain; only one update domain is restarted at a time during planned
// maintenance; two or more VMs in a set meet the 99.95% SLA; sets are still exposed to datacenter-level failures that
// can affect several fault domains, and give lower VM-to-VM latency than zones. "Use availability zones with Virtual
// Machine Scale Sets": instances spread across availability zones meet the 99.99% SLA. The VM SLA's uptime percentage
// rises above its base level only for two or more VMs across two or more zones, or in an availability set.
//
// This example: n identical web VMs (1 to 6) behind a load balancer in a region with three zones. Simplifications:
// counts are worst cases, the most VMs the documented placement rules allow one failure to take; VMs across zones
// go round-robin to zones 1, 2, 3; within a zone this model promises no rack spread (only an availability set does),
// so a rack failure in zone 1 can take every VM there; nonzonal VMs are shown in zone 1, the worst case the docs
// allow; this example's availability set (3 fault domains, 5 update domains) happens to sit in a datacenter in zone
// 1, and the failed rack is its fault domain 0; capacity is not modelled (any running VM answers); the single-VM SLA
// figures depend on disk type and are not quoted, so other placements read "base level".

export type AzzoneModel = 'regional' | 'zonal' | 'set' | 'zones'
export type AzzoneFault = 'none' | 'rack' | 'zone'
export interface AzzoneSetup { model: AzzoneModel; vms: number; fault: AzzoneFault }

export const AZZONE_FAULT_DOMAINS = 3
export const AZZONE_UPDATE_DOMAINS = 5
export const AZZONE_REGION = 'westeurope'

export function azzoneParams(params: Params): AzzoneSetup {
  return {
    model: String(p(params, 'model', 'zonal')) as AzzoneModel,
    vms: Math.max(1, Math.min(6, Number(p(params, 'vms', 3)))),
    fault: String(p(params, 'fault', 'zone')) as AzzoneFault,
  }
}

/** Where each VM runs: its zone (1 to 3) and, in an availability set, its fault and update domain. */
export function azzonePlacement(s: AzzoneSetup) {
  return Array.from({ length: s.vms }, (_, i) => ({
    zone: s.model === 'zones' ? (i % 3) + 1 : 1,
    fd: s.model === 'set' ? i % AZZONE_FAULT_DOMAINS : undefined,
    ud: s.model === 'set' ? i % AZZONE_UPDATE_DOMAINS : undefined,
  }))
}

export function azzoneOutcome(s: AzzoneSetup) {
  const placed = azzonePlacement(s)
  // a zone outage takes every VM in zone 1; a rack failure takes fault domain 0 of a set, or (no promise of rack
  // spread) every VM in zone 1 otherwise
  const isDown = (v: (typeof placed)[number]) =>
    s.fault === 'zone' ? v.zone === 1 : s.fault === 'rack' ? (s.model === 'set' ? v.fd === 0 : v.zone === 1) : false
  const down = placed.filter(isDown).length
  const serving = s.vms - down
  const perZone = [1, 2, 3].map((z) => {
    const here = placed.filter((v) => v.zone === z)
    return { total: here.length, down: here.filter(isDown).length }
  })
  const sla = s.vms >= 2 && s.model === 'zones' ? 99.99 : s.vms >= 2 && s.model === 'set' ? 99.95 : 0
  return {
    down, serving, perZone, sla,
    capacity: Math.round((serving * 100) / s.vms),
    zonesUsed: perZone.filter((z) => z.total > 0).length,
    faultDomains: s.model === 'set' ? Math.min(s.vms, AZZONE_FAULT_DOMAINS) : 0,
    updateDomains: s.model === 'set' ? Math.min(s.vms, AZZONE_UPDATE_DOMAINS) : 0,
  }
}

const MODEL: Record<AzzoneModel, string> = {
  regional: 'nonzonal VMs: Azure picks the zone',
  zonal: 'zonal VMs, all pinned to zone 1',
  set: 'availability set in one datacenter',
  zones: 'VMs spread across zones 1, 2, 3',
}

function slaText(sla: number) {
  return sla ? `${sla}%` : 'base level'
}

function spread(s: AzzoneSetup, o: ReturnType<typeof azzoneOutcome>) {
  if (s.model === 'zones') return `${o.zonesUsed} zone${o.zonesUsed > 1 ? 's' : ''}`
  if (s.model === 'set') return `${o.faultDomains} fault domain${o.faultDomains > 1 ? 's' : ''}`
  if (s.model === 'zonal') return '1 zone'
  return 'zone unknown'
}

/** Each cycle: requests through the load balancer to every zone holding VMs, then the platform's view of the failure. */
export function azzoneCycle(round: number, ctx: SimContext) {
  const s = azzoneParams(ctx.params)
  const o = azzoneOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    o.perZone.forEach((z, i) => {
      if (!z.total) return
      const id = `z${i + 1}`
      const delay = 0.3 + i * 0.15
      if (z.down === z.total) ctx.emit({ hops: ['lb', id], color: COLORS.error, dropAt: 1, dropTag: `${z.down} VM${z.down > 1 ? 's' : ''} down`, delay })
      else ctx.emit({ hops: ['lb', id], color: z.down ? COLORS.miss : COLORS.request, tag: `${z.total - z.down} VM${z.total - z.down > 1 ? 's' : ''}`, back: true, backColor: COLORS.hit, backTag: '200 OK', delay })
    })
    ctx.log('lb', `${o.serving} of ${s.vms} VMs serving: ${MODEL[s.model]}`, o.serving === 0 ? 'err' : o.down ? 'warn' : 'ok')
    if (o.serving === 0) ctx.log('lb', 'no healthy backends: every request fails', 'err')
  } else {
    if (s.fault === 'zone') ctx.emit({ hops: ['plan', 'z1'], color: COLORS.error, dropAt: 1, dropTag: 'zone 1 outage' })
    if (s.fault === 'rack') ctx.emit({ hops: ['plan', 'z1'], color: COLORS.error, dropAt: 1, dropTag: s.model === 'set' ? 'fault domain 0 lost' : 'one rack lost' })
    if (s.fault === 'none') ctx.emit({ hops: ['plan', 'lb'], color: COLORS.sync, tag: `SLA ${slaText(o.sla)}` })
    const why = s.model === 'set'
      ? s.fault === 'zone'
        ? 'the whole set is in one datacenter in zone 1: a datacenter-level failure reaches every fault domain'
        : `fault domains 0 to ${o.faultDomains - 1}, update domains 0 to ${o.updateDomains - 1}: one rack holds at most ${Math.ceil(s.vms / AZZONE_FAULT_DOMAINS)} of the VMs`
      : s.model === 'zones'
        ? `VMs in ${o.zonesUsed} zone${o.zonesUsed > 1 ? 's' : ''}: a failure in zone 1 leaves the VMs in the others`
        : s.model === 'zonal'
          ? 'every VM is pinned to zone 1, and nothing promises separate racks inside it'
          : 'nonzonal: Azure chose the zone, and any zone outage could include all of these VMs'
    ctx.log('plan', why, o.down ? 'warn' : 'info')
    ctx.log('plan', `VM SLA: ${o.sla ? `${o.sla}% for 2 or more VMs ${s.model === 'zones' ? 'across zones' : 'in an availability set'}` : 'base level only'}`, o.sla ? 'ok' : 'warn')
  }
  return 1.3
}

export function azzoneStats(ctx: SimContext): Stat[] {
  const s = azzoneParams(ctx.params)
  const o = azzoneOutcome(s)
  const zone = (i: number): Stat => {
    const z = o.perZone[i]
    const up = z.total - z.down
    const value = !z.total ? 'none' : !z.down ? `${up} running` : !up ? `${z.down} down` : `${up} running, ${z.down} down`
    return { node: `z${i + 1}`, label: `VMs in zone ${i + 1}`, value, num: up, tone: !z.total ? 'neutral' : z.down ? 'bad' : 'good' }
  }
  return [
    { node: 'lb', label: 'VMs serving', value: `${o.serving} of ${s.vms}`, num: o.serving, tone: o.serving === 0 ? 'bad' : o.down ? 'neutral' : 'good', failure: s.fault === 'zone' ? 'Zone 1 outage' : s.fault === 'rack' ? 'A rack in zone 1 failed' : undefined },
    { node: 'lb', label: 'Capacity left', value: `${o.capacity}%`, num: o.capacity, tone: o.capacity === 0 ? 'bad' : o.capacity < 100 ? 'neutral' : 'good' },
    zone(0), zone(1), zone(2),
    { node: 'plan', label: 'VM SLA', value: slaText(o.sla), num: o.sla || undefined, tone: o.sla ? 'good' : 'neutral' },
    { node: 'plan', label: 'Spread over', value: spread(s, o) },
    { node: 'plan', label: 'Worst-case down', value: String(o.down), num: o.down, tone: o.down ? 'bad' : 'good' },
  ]
}

export function azzoneConfig(ctx: SimContext): ConfigFile[] {
  const s = azzoneParams(ctx.params)
  const o = azzoneOutcome(s)
  const vm = (name: string, extra: string) => `az vm create -g web-rg -n ${name} \\\n  --image Ubuntu2204${extra}`
  const create = s.model === 'set'
    ? `az vm availability-set create -g web-rg -n web-set \\\n  --platform-fault-domain-count ${AZZONE_FAULT_DOMAINS} \\\n  --platform-update-domain-count ${AZZONE_UPDATE_DOMAINS}\n${vm('web1', ' --availability-set web-set')}\n# ... ${s.vms} VMs in the set`
    : s.model === 'zones'
      ? `${vm('web1', ' --zone 1')}\n${s.vms > 1 ? vm('web2', ' --zone 2') + '\n' : ''}# ... ${s.vms} VMs, zones 1, 2, 3 in turn`
      : s.model === 'zonal'
        ? `${vm('web1', ' --zone 1')}\n# ... ${s.vms} VMs, all with --zone 1`
        : `${vm('web1', '')}\n# ... ${s.vms} VMs, no --zone: nonzonal`
  const fault = s.fault === 'none' ? 'no failure' : s.fault === 'rack' ? 'one rack in zone 1 has failed' : 'zone 1 is down'
  return [
    { node: 'plan', path: `VMs in ${AZZONE_REGION} (Azure CLI)`, text: create },
    { node: 'lb', path: 'this example', text: `${fault}\n${MODEL[s.model]}\nVMs serving: ${o.serving} of ${s.vms} (worst case)\nVM SLA: ${slaText(o.sla)}` },
  ]
}
