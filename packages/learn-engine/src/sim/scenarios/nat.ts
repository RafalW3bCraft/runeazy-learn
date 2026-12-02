import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'
import { cycledScenario } from './cycled'

// ── IPv4, IPv6 and NAT: who reaches whom, and how many connections one public address can carry ──
//
// A teaching model of app servers in a private subnet, 10.0.1.0/24. A packet to a database on the same subnet goes
// straight to it; a packet to the internet goes to the default route, a NAT gateway that rewrites the private source
// address and port to its public address and a free port. Every connection here goes to one payment API (one
// destination address, port and protocol), so each needs its own public port. AWS documents 55,000 simultaneous
// connections per public IPv4 address to each unique destination; this model uses that figure. With IPv6 the
// servers have global addresses and nothing is translated. Addresses come from the documentation ranges.

export type Family = 'ipv4' | 'ipv6'
/** AWS NAT gateway: up to 55,000 simultaneous connections per IPv4 address to each unique destination. */
export const PORTS_PER_ADDRESS = 55_000
/** AWS NAT gateway: up to 8 IPv4 addresses (1 primary, 7 secondary). */
export const MAX_ADDRESSES = 8
export const SUBNET = '10.0.1.0/24'
export const SERVER = '10.0.1.12'
export const DATABASE = '10.0.1.50'
export const API = '198.51.100.7'
export const PUBLIC = (i: number) => `203.0.113.${10 + i}`
export const SERVER6 = '2001:db8:1::12'
export const API6 = '2001:db8:ff::7'

export interface NatSetup { family: Family; rate: number; held: number; addresses: number }

/** Parse a dotted IPv4 address into a 32-bit number. */
export function ipv4(addr: string): number {
  return addr.split('.').reduce((n, part) => n * 256 + Number(part), 0)
}
/** Is `addr` inside `cidr` (e.g. 10.0.1.0/24)? Compare the first `bits` bits. */
export function inSubnet(addr: string, cidr: string): boolean {
  const [base, len] = cidr.split('/')
  const bits = Number(len)
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return ((ipv4(addr) & mask) >>> 0) === ((ipv4(base) & mask) >>> 0)
}
/** The route a packet from the app servers takes: on the subnet directly, anything else to the NAT gateway. */
export function nextHop(dest: string): 'direct' | 'nat-gateway' {
  return inSubnet(dest, SUBNET) ? 'direct' : 'nat-gateway'
}

/**
 * Steady state by Little's law: each new connection holds a public port for `held` seconds, so `rate x held` ports
 * are wanted at once. Past the pool, new connections cannot get a port and fail.
 */
export function natRun(setup: NatSetup) {
  const wanted = Math.round(setup.rate * setup.held)
  if (setup.family === 'ipv6') return { wanted, capacity: Infinity, inUse: wanted, failingPct: 0, acceptedPerSecond: setup.rate, translated: false }
  const capacity = Math.max(1, Math.min(MAX_ADDRESSES, Math.round(setup.addresses))) * PORTS_PER_ADDRESS
  const inUse = Math.min(wanted, capacity)
  const failing = wanted > capacity ? 1 - capacity / wanted : 0
  return { wanted, capacity, inUse, failingPct: Math.round(failing * 100), acceptedPerSecond: Math.round(setup.rate * (1 - failing)), translated: true }
}

export function natParams(params: Params): NatSetup {
  return {
    family: p(params, 'family', 'ipv4') as Family,
    rate: Number(p(params, 'rate', 300)),
    held: Number(p(params, 'held', 120)),
    addresses: Number(p(params, 'addresses', 1)),
  }
}

function natCycle(round: number, ctx: SimContext) {
  const setup = natParams(ctx.params)
  const run = natRun(setup)
  const v6 = setup.family === 'ipv6'
  // Every fourth round: a connection attempt from the internet that nobody inside asked for.
  if (round % 4 === 3) {
    ctx.emit({ hops: ['outside', 'nat'], color: COLORS.error, tag: v6 ? `SYN to ${SERVER6}` : `SYN to ${PUBLIC(0)}:8080`, dropAt: 1, dropTag: v6 ? 'firewall: unsolicited' : 'no mapping: dropped' })
    ctx.log('nat', v6 ? 'inbound SYN to a server address: not solicited from inside, dropped by the stateful firewall' : 'inbound SYN to the public address: no mapping for this port, dropped', 'warn')
    return 2.2
  }
  // Every fourth round, offset by one: the database, on the same subnet, reached directly.
  if (round % 4 === 1) {
    ctx.emit({ hops: ['servers', 'db'], color: COLORS.request, tag: v6 ? 'to 2001:db8:1::50' : `to ${DATABASE}: same /24`, back: true, backColor: COLORS.hit, backTag: 'direct' })
    ctx.log('servers', `${v6 ? '2001:db8:1::50' : DATABASE} is in ${v6 ? '2001:db8:1::/64' : SUBNET}: delivered on the subnet, not translated`, 'ok')
    return 2.2
  }
  const port = 40_001 + (round % 7)
  const fails = !v6 && run.failingPct > 0 && round % 3 === 2
  ctx.emit({ hops: ['servers', 'nat'], color: COLORS.request, tag: v6 ? `from ${SERVER6}` : `from ${SERVER}:51514` })
  if (fails) {
    ctx.emit({ hops: ['servers', 'nat'], color: COLORS.error, tag: 'new connection', delay: 0.5, dropAt: 1, dropTag: 'no free port' })
    ctx.log('nat', `${run.inUse.toLocaleString('en-US')} of ${run.capacity.toLocaleString('en-US')} ports to ${API}:443 in use: new connection dropped (ErrorPortAllocation)`, 'err')
  }
  ctx.emit({ hops: ['nat', 'api'], color: v6 ? COLORS.request : COLORS.sync, tag: v6 ? `src ${SERVER6} (not translated)` : `src ${PUBLIC(round % Math.max(1, setup.addresses))}:${port}`, delay: 1, back: true, backColor: COLORS.hit, backTag: v6 ? `to ${SERVER6}` : `to ${PUBLIC(0)}:${port}` })
  ctx.emit({ hops: ['nat', 'servers'], color: COLORS.hit, tag: v6 ? 'reply' : `to ${SERVER}:51514`, delay: 3.2, reply: true })
  ctx.log('nat', v6 ? `${SERVER6} -> ${API6}: routed, no translation` : `${SERVER}:51514 -> ${PUBLIC(0)}:${port} for ${API}:443 (mapping added)`, 'info')
  return 4.6
}

function natStats(ctx: SimContext): Stat[] {
  const setup = natParams(ctx.params)
  const run = natRun(setup)
  const v6 = setup.family === 'ipv6'
  return [
    { node: 'nat', label: 'Ports in use', value: v6 ? 'no shared pool' : `${run.inUse.toLocaleString('en-US')} of ${run.capacity.toLocaleString('en-US')}`, num: v6 ? 0 : run.inUse, tone: !v6 && run.wanted > run.capacity ? 'bad' : 'neutral' },
    { node: 'nat', label: 'New connections failing', value: `${run.failingPct}%`, num: run.failingPct, tone: run.failingPct ? 'bad' : 'good' },
    { node: 'servers', label: 'Ports wanted', value: run.wanted.toLocaleString('en-US'), num: run.wanted },
    { node: 'api', label: 'Source the API sees', value: v6 ? 'each server' : `${Math.min(MAX_ADDRESSES, Math.max(1, setup.addresses))} public address${setup.addresses > 1 ? 'es' : ''}`, num: v6 ? 0 : setup.addresses },
    { node: 'api', label: 'Connections accepted / s', value: String(run.acceptedPerSecond), num: run.acceptedPerSecond },
    { node: 'db', label: 'Path', value: 'direct', num: 1 },
    { node: 'outside', label: 'Unsolicited inbound', value: v6 ? 'firewall drops' : 'no mapping: drops', num: 0 },
  ]
}

function natConfig(ctx: SimContext): ConfigFile[] {
  const setup = natParams(ctx.params)
  const run = natRun(setup)
  const v6 = setup.family === 'ipv6'
  return [
    { node: 'servers', path: 'ip route (on an app server)', text: v6 ? '2001:db8:1::/64 dev eth0 proto kernel\ndefault via fe80::1 dev eth0' : `${SUBNET} dev eth0 proto kernel scope link src ${SERVER}\ndefault via 10.0.1.1 dev eth0` },
    { node: 'nat', path: v6 ? 'no translation (IPv6)' : 'translation table (sample)', text: v6 ? `servers use their own global addresses\ninbound: only replies to connections opened from inside\nports wanted: ${run.wanted.toLocaleString('en-US')}, no shared pool` : `inside              outside              destination\n${SERVER}:51514  ${PUBLIC(0)}:40001  ${API}:443\n${SERVER}:51515  ${PUBLIC(0)}:40002  ${API}:443\n10.0.1.13:49200   ${PUBLIC(0)}:40003  ${API}:443\n...\nports per address per destination: ${PORTS_PER_ADDRESS.toLocaleString('en-US')}\naddresses: ${setup.addresses}  capacity: ${run.capacity.toLocaleString('en-US')}\nwanted: ${setup.rate}/s x ${setup.held} s = ${run.wanted.toLocaleString('en-US')}` },
  ]
}

export const natScenario = cycledScenario({ cycle: natCycle, stats: natStats, config: natConfig })
