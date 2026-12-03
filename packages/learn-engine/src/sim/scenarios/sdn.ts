import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Software-defined networking: a control plane programs virtual networks into every host ──
//
// VMs in one virtual network run on a pool of 10,000 hosts (the pool in Andromeda's evaluation); each VM is assumed
// to land on a different host until every host has one. Preprogrammed, every host with a VM in the network holds a
// route to every VM: n x h routes, the O(n x h) Andromeda reports (it measured 487M flows for 40k VMs; n x h gives
// 400M). With Hoverboards, hosts send unknown destinations to gateways and the control plane programs only busy
// flows as direct host-to-host routes, which grows linearly; the model scales Andromeda's 40k-VM measurement, 1.5M
// flows, to 37.5 per VM. Through the gateways goes under 1% of cluster bandwidth (Andromeda, about 50k offloaded
// flows). Packets are encapsulated as in VXLAN (RFC 7348): 50 bytes of outer IPv4, UDP, VXLAN and inner Ethernet
// headers on top of the guest's IP packet. A tunnel endpoint must not fragment, so a packet larger than the underlay's
// MTU is dropped. Payload efficiency counts a 40-byte inner TCP/IP header.

export const HOST_POOL = 10_000
export const OVERHEAD = 50
export const HOVER_PER_VM = 1.5e6 / 40_000
export type SdnModel = 'pre' | 'hover'
export interface SdnSetup { vms: number; model: SdnModel; underlay: number; guest: number }

export function sdnParams(params: Params): SdnSetup {
  return {
    vms: Number(p(params, 'vms', 10000)),
    model: p(params, 'model', 'hover') as SdnModel,
    underlay: Number(p(params, 'underlay', 1500)),
    guest: Number(p(params, 'guest', 1450)),
  }
}

const fmt = (n: number) => {
  if (n >= 1e6) return `${Math.round((n / 1e6) * 10) / 10}M`
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`
  return n.toLocaleString('en-GB')
}

export function sdnOutcome(s: SdnSetup) {
  const hosts = Math.min(s.vms, HOST_POOL)
  const routes = s.model === 'pre' ? s.vms * hosts : s.vms * HOVER_PER_VM
  const perHost = routes / hosts
  const wire = s.guest + OVERHEAD
  const fits = wire <= s.underlay
  const efficiency = fits ? Math.round(((s.guest - 40) / wire) * 1000) / 10 : 0
  return { hosts, routes, perHost: Math.round(perHost * 10) / 10, wire, fits, efficiency, routesLabel: fmt(routes) }
}

/** Packets cross the underlay inside a tunnel; the controller programs routes into the hosts. */
export function sdnCycle(round: number, ctx: SimContext) {
  const s = sdnParams(ctx.params)
  const o = sdnOutcome(s)
  if (round % 2 === 0) {
    ctx.emit({ hops: ['controller', 'hostA'], color: COLORS.sync, tag: `${fmt(o.perHost)} routes per host` })
    ctx.emit({ hops: ['controller', 'hostB'], color: COLORS.sync, tag: s.model === 'pre' ? 'every VM' : 'busy flows only', delay: 0.2 })
    ctx.log('controller', `${o.routesLabel} routes to program across ${o.hosts.toLocaleString('en-GB')} hosts (${s.model === 'pre' ? 'preprogrammed' : 'Hoverboard'})`, s.model === 'pre' && o.routes > 1e8 ? 'warn' : 'info')
  }
  if (!o.fits) {
    ctx.emit({ hops: ['vmA', 'hostA', 'fabric'], color: COLORS.error, tag: `${o.wire} bytes`, delay: 0.6, dropAt: 2, dropTag: `over MTU ${s.underlay}` })
    ctx.log('hostA', `${s.guest}-byte packet + ${OVERHEAD} bytes of tunnel = ${o.wire}, over the ${s.underlay}-byte underlay: dropped`, 'err')
    return 2.6
  }
  ctx.emit({ hops: ['vmA', 'hostA', 'fabric', 'hostB', 'vmB'], color: COLORS.request, tag: `${s.guest} + ${OVERHEAD} bytes`, delay: 0.6 })
  if (s.model === 'hover' && round % 3 === 1) {
    ctx.emit({ hops: ['hostA', 'gateway', 'hostB'], color: COLORS.miss, tag: 'idle flow via gateway', delay: 1.2 })
  }
  return 2.6
}

export function sdnStats(ctx: SimContext): Stat[] {
  const s = sdnParams(ctx.params)
  const o = sdnOutcome(s)
  return [
    { node: 'controller', label: 'Routes to program', value: o.routesLabel, num: o.routes, tone: s.model === 'pre' && o.routes > 1e8 ? 'bad' : 'neutral' },
    { node: 'hostA', label: 'Routes on each host', value: fmt(o.perHost), num: o.perHost },
    { node: 'controller', label: 'Hosts with a VM', value: o.hosts.toLocaleString('en-GB'), num: o.hosts },
    { node: 'gateway', label: 'Traffic via gateways', value: s.model === 'hover' ? 'under 1%' : 'none', num: s.model === 'hover' ? 1 : 0 },
    { node: 'fabric', label: 'Packet on the wire', value: `${o.wire} bytes`, num: o.wire, tone: o.fits ? 'good' : 'bad', ...(o.fits ? {} : { failure: `${o.wire}-byte tunnel packets exceed the ${s.underlay}-byte MTU` }) },
    { node: 'fabric', label: 'Fits the underlay', value: o.fits ? 'yes' : 'no', num: o.fits ? 1 : 0, tone: o.fits ? 'good' : 'bad' },
    { node: 'vmB', label: 'Payload efficiency', value: `${o.efficiency}%`, num: o.efficiency },
  ]
}

export function sdnConfig(ctx: SimContext): ConfigFile[] {
  const s = sdnParams(ctx.params)
  const o = sdnOutcome(s)
  return [
    { node: 'controller', path: 'programming', text: `${s.vms.toLocaleString('en-GB')} VMs on ${o.hosts.toLocaleString('en-GB')} hosts\n${s.model === 'pre' ? `preprogrammed: n x h = ${s.vms.toLocaleString('en-GB')} x ${o.hosts.toLocaleString('en-GB')}` : `Hoverboard: about ${HOVER_PER_VM} offloaded flows per VM`} = ${o.routesLabel} routes\nper host: ${fmt(o.perHost)}` },
    { node: 'fabric', path: 'encapsulation', text: `guest packet: ${s.guest} bytes\n+ outer IPv4 20, UDP 8, VXLAN 8, inner Ethernet 14 = ${OVERHEAD}\non the wire: ${o.wire} of ${s.underlay}: ${o.fits ? 'fits' : 'dropped, no fragmenting'}` },
    { node: 'vmB', path: 'efficiency', text: o.fits ? `payload: ${s.guest} - 40 = ${s.guest - 40} bytes\nefficiency: ${s.guest - 40} / ${o.wire} = ${o.efficiency}%` : 'nothing delivered' },
  ]
}
