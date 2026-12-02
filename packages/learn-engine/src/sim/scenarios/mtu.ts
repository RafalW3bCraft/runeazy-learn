import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'
import { cycledScenario } from './cycled'

// ── MTU, packet loss and latency: why big packets vanish, and why a lossy, distant path is slow ──
//
// A teaching model of a 10 MB download over TCP across a path whose middle link may be a VXLAN tunnel. Packets are
// sent with Don't Fragment set (RFC 1191). A packet larger than the path MTU is dropped by the router before the
// tunnel, which sends ICMP "fragmentation needed" with the next-hop MTU, unless ICMP is blocked. Separately, the
// steady throughput of a loss-limited TCP flow is estimated from RFC 3649's average window of about 1.2/sqrt(p)
// segments, sent once per round trip, capped by a 100 Mb/s link.

export type Tunnel = 'none' | 'vxlan'
export type Icmp = 'allowed' | 'blocked'
export type Fix = 'none' | 'clamp'
export interface PathSetup { tunnel: Tunnel; icmp: Icmp; fix: Fix; rtt: number; loss: number }

export const ETHERNET_MTU = 1500
/** VXLAN over IPv4 adds an outer IPv4 header (20), UDP (8), VXLAN (8) and the inner Ethernet header (14): 50 bytes. */
export const VXLAN_OVERHEAD = 20 + 8 + 8 + 14
/** IPv4 (20) and TCP (20) headers without options. */
export const HEADERS = 40
export const LINK_MBPS = 100
export const FILE_MB = 10
/** RFC 3649: standard TCP's average congestion window is roughly 1.2 / sqrt(p) segments. */
export const WINDOW_CONSTANT = 1.2

export const pathMtu = (tunnel: Tunnel) => (tunnel === 'vxlan' ? ETHERNET_MTU - VXLAN_OVERHEAD : ETHERNET_MTU)

/** What happens to the full-size packets of the download. */
export function sizeOutcome(s: PathSetup) {
  const mtu = pathMtu(s.tunnel)
  // MSS clamping: the router rewrites the MSS option in SYNs to fit the path, so no packet is ever too big.
  const mss = s.fix === 'clamp' ? mtu - HEADERS : ETHERNET_MTU - HEADERS
  const firstPacket = mss + HEADERS
  if (firstPacket <= mtu) return { mtu, mss, packet: firstPacket, tooBig: false, icmpSeen: false, stalls: false, extraRtts: 0 }
  // Too big: dropped. With ICMP the sender learns the MTU and resends smaller one round trip later; without, it hangs.
  if (s.icmp === 'allowed') return { mtu, mss: mtu - HEADERS, packet: mtu, tooBig: true, icmpSeen: true, stalls: false, extraRtts: 1 }
  return { mtu, mss, packet: firstPacket, tooBig: true, icmpSeen: false, stalls: true, extraRtts: Infinity }
}

/** Steady throughput in Mb/s: the loss-limited window (RFC 3649) once per RTT, capped by the link. */
export function throughputMbps(mss: number, rttMs: number, lossPct: number) {
  if (lossPct <= 0) return LINK_MBPS
  const windowSegments = WINDOW_CONSTANT / Math.sqrt(lossPct / 100)
  const mbps = (windowSegments * mss * 8) / (rttMs / 1000) / 1e6
  return Math.min(LINK_MBPS, mbps)
}

export function pathRun(s: PathSetup) {
  const size = sizeOutcome(s)
  const mbps = throughputMbps(size.mss, s.rtt, s.loss)
  // Handshake (1 RTT) and request (1 RTT), any PMTUD round trip, then the bytes at the steady rate.
  const seconds = size.stalls ? Infinity : ((2 + size.extraRtts) * s.rtt) / 1000 + (FILE_MB * 8) / mbps
  const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d
  return { ...size, mbps: round(mbps), seconds: Number.isFinite(seconds) ? round(seconds, 2) : Infinity, windowSegments: s.loss > 0 ? round(WINDOW_CONSTANT / Math.sqrt(s.loss / 100)) : null }
}

export function pathParams(params: Params): PathSetup {
  return {
    tunnel: p(params, 'tunnel', 'none') as Tunnel,
    icmp: p(params, 'icmp', 'allowed') as Icmp,
    fix: p(params, 'fix', 'none') as Fix,
    rtt: Number(p(params, 'rtt', 50)),
    loss: Number(p(params, 'loss', 0)),
  }
}

function mtuCycle(round: number, ctx: SimContext) {
  const s = pathParams(ctx.params)
  const run = pathRun(s)
  const step = 1.2
  ctx.emit({ hops: ['client', 'router', 'tunnel', 'server'], color: COLORS.request, tag: s.fix === 'clamp' ? `SYN mss 1460 -> ${run.mss}` : 'SYN mss 1460' , back: true, backColor: COLORS.hit, backTag: 'SYN-ACK' })
  ctx.emit({ hops: ['client', 'router', 'tunnel', 'server'], color: COLORS.request, tag: 'GET /file (small)', delay: step * 3 })
  const t = step * 6
  if (run.tooBig) {
    ctx.emit({ hops: ['server', 'tunnel', 'router'], color: COLORS.error, tag: `${ETHERNET_MTU} bytes, DF`, delay: t, dropAt: 2, dropTag: `too big for ${run.mtu}` })
    if (run.icmpSeen) {
      ctx.emit({ hops: ['router', 'tunnel', 'server'], color: COLORS.dns, tag: `ICMP frag needed, mtu ${run.mtu}`, delay: t + step * 2, reply: true })
      ctx.emit({ hops: ['server', 'tunnel', 'router', 'client'], color: COLORS.hit, tag: `${run.packet} bytes`, delay: t + step * 4, reply: true })
      ctx.log('server', `ICMP type 3 code 4, next-hop MTU ${run.mtu}: path MTU lowered, segments resent at ${run.packet} bytes`, 'warn')
    } else {
      ctx.emit({ hops: ['router', 'tunnel'], color: COLORS.error, tag: 'ICMP frag needed', delay: t + step * 2, dropAt: 1, dropTag: 'blocked' })
      if (round % 2) ctx.emit({ hops: ['server', 'tunnel', 'router'], color: COLORS.error, tag: 'retransmit 1500 bytes', delay: t + step * 4, dropAt: 2, dropTag: 'too big again' })
      ctx.log('client', 'handshake and request went through; no data arrives: a PMTUD black hole', 'err')
    }
    return t + step * 7
  }
  ctx.emit({ hops: ['server', 'tunnel', 'router', 'client'], color: s.loss > 0 && round % 3 === 2 ? COLORS.miss : COLORS.hit, tag: `${run.packet} bytes${s.loss > 0 && round % 3 === 2 ? ': one lost, window halves' : ''}`, delay: t, reply: true })
  ctx.log('client', `${run.mbps} Mb/s at ${s.rtt} ms and ${s.loss}% loss: 10 MB in ${run.seconds} s`, s.loss > 0 ? 'warn' : 'ok')
  return t + step * 5
}

function mtuStats(ctx: SimContext): Stat[] {
  const s = pathParams(ctx.params)
  const run = pathRun(s)
  return [
    { node: 'tunnel', label: 'Path MTU', value: `${run.mtu} bytes`, num: run.mtu },
    { node: 'router', label: 'Too big, dropped', value: run.tooBig ? (run.stalls ? 'every data packet' : 'until PMTUD') : 'none', num: run.tooBig ? 1 : 0, tone: run.stalls ? 'bad' : 'neutral' },
    { node: 'server', label: 'Packet size sent', value: `${run.packet} bytes`, num: run.packet },
    { node: 'client', label: 'Download', value: run.stalls ? 'hangs' : `${run.seconds} s`, num: run.stalls ? 0 : run.seconds, tone: run.stalls ? 'bad' : 'neutral', ...(run.stalls ? { failure: 'data packets too big for the path, and ICMP blocked' } : {}) },
    { node: 'client', label: 'Throughput', value: run.stalls ? '0 Mb/s' : `${run.mbps} Mb/s`, num: run.stalls ? 0 : run.mbps },
    { node: 'server', label: 'Average window', value: run.windowSegments === null ? 'link-limited' : `${run.windowSegments} segments`, num: run.windowSegments ?? 0 },
  ]
}

function mtuConfig(ctx: SimContext): ConfigFile[] {
  const s = pathParams(ctx.params)
  const run = pathRun(s)
  return [
    { node: 'tunnel', path: 'path MTU', text: `link MTU: ${ETHERNET_MTU}\n${s.tunnel === 'vxlan' ? `VXLAN overhead: outer IPv4 20 + UDP 8 + VXLAN 8 + inner Ethernet 14 = ${VXLAN_OVERHEAD}\npath MTU: ${ETHERNET_MTU} - ${VXLAN_OVERHEAD} = ${run.mtu}` : 'no tunnel: path MTU 1500'}\nICMP from routers: ${s.icmp}\n${s.fix === 'clamp' ? `iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN \\\n  -j TCPMSS --set-mss ${run.mtu - HEADERS}` : 'no MSS clamping'}` },
    { node: 'client', path: 'throughput estimate', text: s.loss > 0 ? `window ~ 1.2 / sqrt(${s.loss / 100}) = ${run.windowSegments} segments (RFC 3649)\nthroughput ~ window x MSS x 8 / RTT\n  = ${run.windowSegments} x ${run.mss} x 8 / ${s.rtt / 1000} s = ${run.mbps} Mb/s` : `no loss: limited by the ${LINK_MBPS} Mb/s link` },
  ]
}

export const mtuScenario = cycledScenario({ cycle: mtuCycle, stats: mtuStats, config: mtuConfig })
