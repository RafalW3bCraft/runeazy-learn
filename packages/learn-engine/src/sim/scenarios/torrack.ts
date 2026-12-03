import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Racks and top-of-rack switches: how much of a server's bandwidth survives leaving the rack ──
//
// Each server connects to the rack's top-of-rack (ToR) switch; the ToR connects up to the fabric through a few
// uplinks. Oversubscription is the servers' total bandwidth over the uplinks' (Al-Fares et al., 2008, define it as
// worst-case achievable aggregate host bandwidth over bisection bandwidth; typical designs 2.5:1 to 8:1). Traffic
// between servers in the same rack goes through the ToR only, which is assumed non-blocking. Traffic leaving the
// rack shares the live uplinks; when it asks for more than they carry, every server's off-rack share is cut in the
// same proportion (fair sharing, as ECMP over many flows roughly gives). The defaults are Google's 2004 four-post
// racks (up to 40 servers per ToR, Jupiter Rising) and Facebook's 2014 fabric ToR (4 x 40G uplinks, 10G servers).

export const UPLINKS: Record<string, { label: string; n: number; gbps: number }> = {
  '4x40': { label: '4 x 40G', n: 4, gbps: 40 },
  '4x100': { label: '4 x 100G', n: 4, gbps: 100 },
  '8x100': { label: '8 x 100G', n: 8, gbps: 100 },
}
export interface RackSetup { servers: number; nic: number; uplinks: string; offRack: number; failed: number }

export function rackParams(params: Params): RackSetup {
  return {
    servers: Number(p(params, 'servers', 40)),
    nic: Number(p(params, 'nic', 10)),
    uplinks: String(p(params, 'uplinks', '4x40')),
    offRack: Number(p(params, 'offRack', 20)),
    failed: Number(p(params, 'failed', 0)),
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10
const r2 = (x: number) => Math.round(x * 100) / 100

export function rackOutcome(s: RackSetup) {
  const up = UPLINKS[s.uplinks] ?? UPLINKS['4x40']
  const down = s.servers * s.nic
  const upTotal = up.n * up.gbps
  const live = Math.max(0, up.n - s.failed) * up.gbps
  const share = s.offRack / 100
  const offDemand = down * share
  const scale = offDemand > 0 ? Math.min(1, live / offDemand) : 1
  const perServer = s.nic * (1 - share) + s.nic * share * scale
  return {
    up, down, upTotal, live,
    ratio: r2(down / upTotal),
    liveRatio: live > 0 ? r2(down / live) : Infinity,
    offDemand: r1(offDemand),
    loadPct: live > 0 ? Math.round((offDemand / live) * 100) : Infinity,
    congested: offDemand > live,
    perServer: r1(perServer),
    worstCase: r1(Math.min(s.nic, live / s.servers)),
    offScalePct: Math.round(scale * 100),
  }
}

const fmtRatio = (x: number) => (Number.isFinite(x) ? `${x}:1` : 'no uplink')

/** Traffic inside the rack turns at the ToR; traffic leaving it climbs the uplinks to the fabric. */
export function rackCycle(_round: number, ctx: SimContext) {
  const s = rackParams(ctx.params)
  const o = rackOutcome(s)
  ctx.emit({ hops: ['servers', 'tor', 'peer'], color: COLORS.hit, tag: `in-rack, ${s.nic} Gb/s` })
  if (o.congested) {
    ctx.emit({ hops: ['servers', 'tor', 'fabric', 'remote'], color: COLORS.miss, tag: `off-rack, cut to ${o.offScalePct}%`, delay: 0.5 })
    ctx.log('tor', `${o.offDemand} Gb/s wants to leave the rack; ${o.live} Gb/s of uplinks: each flow gets ${o.offScalePct}%`, 'warn')
  } else {
    ctx.emit({ hops: ['servers', 'tor', 'fabric', 'remote'], color: COLORS.request, tag: `off-rack, ${o.offDemand} Gb/s`, delay: 0.5 })
    ctx.log('tor', `${o.offDemand} of ${o.live} Gb/s of uplink in use (${o.loadPct}%)`, 'ok')
  }
  if (s.failed > 0) ctx.log('fabric', `${s.failed} uplink down: ${o.live} of ${o.upTotal} Gb/s left, oversubscription now ${fmtRatio(o.liveRatio)}`, 'warn')
  return 2.4
}

export function rackStats(ctx: SimContext): Stat[] {
  const s = rackParams(ctx.params)
  const o = rackOutcome(s)
  return [
    { node: 'servers', label: 'Server bandwidth', value: `${o.down.toLocaleString('en-GB')} Gb/s`, num: o.down },
    { node: 'fabric', label: 'Uplink bandwidth', value: `${o.live} Gb/s`, num: o.live },
    { node: 'tor', label: 'Oversubscription', value: fmtRatio(o.liveRatio), num: Number.isFinite(o.liveRatio) ? o.liveRatio : 999 },
    { node: 'tor', label: 'Off-rack demand', value: `${o.offDemand} Gb/s`, num: o.offDemand },
    { node: 'fabric', label: 'Uplink load', value: Number.isFinite(o.loadPct) ? `${o.loadPct}%` : 'no uplink', num: Number.isFinite(o.loadPct) ? o.loadPct : 999, tone: o.congested ? 'bad' : 'good', ...(o.congested ? { failure: `${o.offDemand} Gb/s wants to leave the rack over ${o.live} Gb/s of uplinks` } : {}) },
    { node: 'servers', label: 'Per-server throughput', value: `${o.perServer} Gb/s`, num: o.perServer, tone: o.perServer < s.nic ? 'bad' : 'good' },
    { node: 'remote', label: 'Worst case per server', value: `${o.worstCase} Gb/s`, num: o.worstCase },
  ]
}

export function rackConfig(ctx: SimContext): ConfigFile[] {
  const s = rackParams(ctx.params)
  const o = rackOutcome(s)
  return [
    { node: 'tor', path: 'tor', text: `down: ${s.servers} servers x ${s.nic} Gb/s = ${o.down} Gb/s\nup: ${o.up.label} = ${o.upTotal} Gb/s${s.failed ? `, ${o.live} live` : ''}\noversubscription: ${o.down} / ${o.live} = ${fmtRatio(o.liveRatio)}` },
    { node: 'servers', path: 'traffic', text: `${s.offRack}% of each server's traffic leaves the rack\noff-rack demand: ${o.down} x ${s.offRack}% = ${o.offDemand} Gb/s\nuplink load: ${Number.isFinite(o.loadPct) ? `${o.loadPct}%` : 'no uplink'}${o.congested ? `, off-rack flows cut to ${o.offScalePct}%` : ''}\nper server: ${o.perServer} Gb/s of ${s.nic}` },
    { node: 'remote', path: 'worst case', text: `every server sending off-rack at once:\n${o.live} Gb/s / ${s.servers} servers = ${o.worstCase} Gb/s each` },
  ]
}
