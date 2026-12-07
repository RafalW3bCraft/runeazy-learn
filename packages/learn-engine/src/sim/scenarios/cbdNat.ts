import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Sharing public IPv4 addresses for outbound traffic: SNAT ports given to each VM, or one pool on demand ──
//
// Microsoft Learn, "Use Source Network Address Translation (SNAT) for outbound connections" (Azure Load Balancer,
// updated 2026-08-18): each frontend public IP gives 64,000 ports eligible for SNAT; every connection to the same
// destination IP and port needs its own SNAT port; without outbound rules the load balancer preallocates ports per
// backend instance from a table by pool size (1-50 VMs: 1,024; 51-100: 512; 101-200: 256; 201-400: 128; 401-800: 64;
// 801-1,000: 32), per frontend IP, up to a maximum of 1,024 ("MIN(table ports * frontend IPs, 1024)"); "SNAT
// exhaustion occurs when a backend instance runs out of given SNAT ports. A load balancer can still have unused SNAT
// ports"; with outbound rules, ports per instance = frontend IPs * 64K / backend instances. "Outbound rules for Azure
// Load Balancer" (updated 2026-09-03): ports are given in multiples of 8; giving more than the IPs provide is rejected;
// idle timeout 4 to 120 minutes, default 4. "SNAT with Azure NAT Gateway" and "Azure NAT Gateway resource": each NAT
// gateway public IP provides 64,512 SNAT ports, up to 16 IPs; the inventory is used on demand by any VM in the subnet,
// with no preallocation; up to 50,000 concurrent connections per public IP to the same destination endpoint.
//
// The story: a subnet of backend VMs reaches one payment API (one destination IP and port). One VM is busy and needs
// 1,500 SNAT ports at once; every other VM needs 50. Simplifications, all this example's: the demand is steady (open
// connections plus closed ones whose ports are not yet released), all to one destination, TCP only; the outbound rule
// is set by Microsoft's formula for the current pool size, rounded down to a multiple of 8; a connection that finds no
// port fails rather than waiting; inbound rules that would take ports from the frontend are left out; the busy VM's
// failures never spill onto the others, and idle timeouts and port reuse timers are described, not modelled.

export type CbnatMethod = 'default' | 'rule' | 'natgw'
export interface CbnatSetup { method: CbnatMethod; vms: number; ips: number }

/** This example's: SNAT ports the busy VM needs at once to the payment API. */
export const CBNAT_BUSY = 1500
/** This example's: SNAT ports every other VM needs at once to the same API. */
export const CBNAT_QUIET = 50
/** Ports eligible for SNAT per load balancer frontend IP. */
export const CBNAT_LB_PORTS = 64000
/** SNAT ports per NAT gateway public IP. */
export const CBNAT_NATGW_PORTS = 64512
/** NAT gateway: concurrent connections per public IP to the same destination endpoint. */
export const CBNAT_NATGW_PER_DEST = 50000
/** Default port allocation never gives one instance more than this. */
export const CBNAT_DEFAULT_CAP = 1024

/** Default SNAT ports per instance for a single frontend IP, by backend pool size. */
export function cbnatDefaultPorts(vms: number): number {
  if (vms <= 50) return 1024
  if (vms <= 100) return 512
  if (vms <= 200) return 256
  if (vms <= 400) return 128
  if (vms <= 800) return 64
  return 32
}

export function cbnatParams(params: Params): CbnatSetup {
  const m = String(p(params, 'method', 'default'))
  return {
    method: (m === 'rule' || m === 'natgw' ? m : 'default') as CbnatMethod,
    vms: Number(p(params, 'vms', 50)),
    ips: Number(p(params, 'ips', 1)),
  }
}

export function cbnatOutcome(s: CbnatSetup) {
  const natgw = s.method === 'natgw'
  const pool = s.ips * (natgw ? CBNAT_NATGW_PORTS : CBNAT_LB_PORTS)
  const tableOne = cbnatDefaultPorts(s.vms)
  /** Ports set aside for each VM; null for the NAT gateway, which preallocates nothing. */
  let perVm: number | null = null
  if (s.method === 'default') perVm = Math.min(tableOne * s.ips, CBNAT_DEFAULT_CAP)
  if (s.method === 'rule') perVm = Math.floor((s.ips * CBNAT_LB_PORTS) / s.vms / 8) * 8
  const demand = CBNAT_BUSY + (s.vms - 1) * CBNAT_QUIET
  let failed: number
  let quietFailed = 0
  let inUse: number
  let reservedIdle: number
  let reserved: number
  if (perVm === null) {
    const limit = Math.min(pool, s.ips * CBNAT_NATGW_PER_DEST)
    failed = Math.max(0, demand - limit)
    inUse = demand - failed
    reservedIdle = 0
    reserved = 0
  } else {
    failed = Math.max(0, CBNAT_BUSY - perVm)
    quietFailed = Math.max(0, CBNAT_QUIET - perVm) * (s.vms - 1)
    inUse = Math.min(CBNAT_BUSY, perVm) + (s.vms - 1) * Math.min(CBNAT_QUIET, perVm)
    reservedIdle = (s.vms - 1) * Math.max(0, perVm - CBNAT_QUIET)
    reserved = perVm * s.vms
  }
  return {
    ...s,
    natgw,
    pool,
    tableOne,
    perVm,
    capped: s.method === 'default' && tableOne * s.ips > CBNAT_DEFAULT_CAP,
    demand,
    failed,
    quietFailed,
    inUse,
    free: pool - inUse,
    reserved,
    reservedIdle,
    reached: demand - failed - quietFailed,
  }
}

const methodName: Record<CbnatMethod, string> = {
  default: 'load balancer, default port allocation',
  rule: 'load balancer outbound rule',
  natgw: 'NAT gateway',
}

/** One round of connections from the busy VM and a quiet VM to the payment API, through the SNAT device. */
export function cbnatCycle(round: number, ctx: SimContext) {
  const s = cbnatParams(ctx.params)
  const o = cbnatOutcome(s)
  const given = o.perVm === null ? 'from the shared pool' : `${o.perVm} ports given`
  ctx.emit({ hops: ['quiet', 'snat', 'ips', 'api'], color: COLORS.request, tag: 'POST /pay', back: true, backColor: COLORS.hit, backTag: '200 OK' })
  if (o.failed > 0) {
    ctx.emit({ hops: ['busy', 'snat', 'ips', 'api'], color: COLORS.request, tag: `connection ${CBNAT_BUSY}`, dropAt: 1, dropTag: 'no SNAT port left', delay: 0.4 })
  } else {
    ctx.emit({ hops: ['busy', 'snat', 'ips', 'api'], color: COLORS.request, tag: `connection ${CBNAT_BUSY}`, back: true, backColor: COLORS.hit, backTag: '200 OK', delay: 0.4 })
  }
  if (o.perVm !== null) ctx.emit({ hops: ['snat', 'quiet'], color: COLORS.sync, tag: `${o.perVm} ports each`, delay: 0.8 })
  if (round % 2 === 0) {
    ctx.log('snat', `${methodName[s.method]}: ${s.vms} VMs, ${s.ips} public IP${s.ips > 1 ? 's' : ''}, ${o.pool} ports in the pool`, 'info')
    ctx.log('busy', o.failed > 0
      ? `busy VM needs ${CBNAT_BUSY} ports, ${given}: ${o.failed} connections fail while ${o.free} ports sit free`
      : `busy VM needs ${CBNAT_BUSY} ports, ${given}: every connection gets a port`, o.failed > 0 ? 'err' : 'ok')
  }
  return 2.4
}

export function cbnatStats(ctx: SimContext): Stat[] {
  const s = cbnatParams(ctx.params)
  const o = cbnatOutcome(s)
  return [
    { node: 'busy', label: 'Failed connections', value: String(o.failed), num: o.failed, tone: o.failed ? 'bad' : 'good', failure: o.failed ? 'The busy VM has run out of its SNAT ports' : undefined },
    o.perVm === null
      ? { node: 'busy', label: 'SNAT ports per VM', value: 'on demand' }
      : { node: 'busy', label: 'SNAT ports per VM', value: String(o.perVm), num: o.perVm, tone: o.perVm < CBNAT_BUSY ? 'bad' : 'good' },
    { node: 'quiet', label: 'Ports reserved, unused', value: String(o.reservedIdle), num: o.reservedIdle, tone: o.reservedIdle ? 'neutral' : 'good' },
    { node: 'snat', label: 'Ports in use', value: String(o.inUse), num: o.inUse },
    { node: 'ips', label: 'SNAT ports in pool', value: String(o.pool), num: o.pool },
    { node: 'api', label: 'Connections reaching API', value: String(o.reached), num: o.reached },
  ]
}

export function cbnatConfig(ctx: SimContext): ConfigFile[] {
  const s = cbnatParams(ctx.params)
  const o = cbnatOutcome(s)
  let text: string
  if (s.method === 'default') {
    text = [
      'outbound rule: allocatedOutboundPorts 0 (default allocation)',
      `pool of ${s.vms} VMs: ${o.tableOne} ports per frontend IP`,
      `MIN(${o.tableOne} x ${s.ips} IPs, 1024) = ${o.perVm} per VM${o.capped ? ' (capped)' : ''}`,
      'idleTimeoutInMinutes 4',
    ].join('\n')
  } else if (s.method === 'rule') {
    text = [
      `outbound rule: frontend IPs ${s.ips}`,
      `allocatedOutboundPorts ${o.perVm}`,
      `= ${s.ips} x 64000 / ${s.vms} VMs, in multiples of 8`,
      'idleTimeoutInMinutes 4',
    ].join('\n')
  } else {
    text = [
      `NAT gateway on the subnet, ${s.ips} public IP${s.ips > 1 ? 's' : ''}`,
      `${o.pool} SNAT ports, used on demand by any VM`,
      `up to ${s.ips * CBNAT_NATGW_PER_DEST} connections to one destination`,
      'idleTimeoutInMinutes 4',
    ].join('\n')
  }
  return [{ node: 'snat', path: 'outbound SNAT', text }, {
    node: 'busy',
    path: 'this example',
    text: [
      `busy VM: ${CBNAT_BUSY} ports at once to the payment API`,
      `other ${s.vms - 1} VMs: ${CBNAT_QUIET} each`,
      `demand ${o.demand}, in use ${o.inUse}, failed ${o.failed + o.quietFailed}`,
    ].join('\n'),
  }]
}
