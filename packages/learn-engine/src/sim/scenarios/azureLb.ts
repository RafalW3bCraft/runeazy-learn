import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure Load Balancer or Application Gateway v2: layer 4 flows against layer 7 paths and autoscaling ──
//
// Microsoft Learn, "What is Azure Load Balancer?" and "Azure Load Balancer components": Load Balancer operates at
// layer 4; it distributes inbound flows to backend pool instances by load-balancing rules and health probes. A rule
// maps a frontend IP configuration and port to a backend pool; several rules, each with its own pool, split traffic
// by frontend port and protocol. "Azure Load Balancer distribution modes": the default is a five-tuple hash (source
// IP and port, destination IP and port, protocol); session persistence uses a two- or three-tuple hash instead.
// "Load balancing options" (Azure Architecture Center): Load Balancer is a passthrough load balancer without
// layer 7 capabilities; Application Gateway is a terminating (proxy) load balancer with path-based routing.
// "URL Path Based Routing overview": a urlPathMap sends /video/* to one backend pool and everything that matches no
// path rule to the default pool. "Scaling Application Gateway v2 and WAF v2": with autoscaling, the minimum
// instance count (0 to 100) keeps instances even without traffic, the maximum defaults to 10 (up to 125), and for
// the Standard tier a new instance takes approximately three to five minutes to provision; each instance handles up
// to 10 capacity units. "Application Gateway high traffic support": until the new instances are ready, short
// spikes can stress the existing instances and cause latency or loss of traffic; set the minimum so that bursts are
// absorbed. "Understanding pricing for Application Gateway": a Standard_v2 compute unit handles approximately 50
// connections a second with an RSA 2048-bit TLS certificate, an instance 10 compute units, and the minimum instance
// count reserves (and bills) 10 capacity units per instance.
//
// This example's numbers: a shop receives 1,000 requests a second, each on a new TLS connection, 30% of them for
// /video/*; a burst multiplies the rate. 10 compute units x 50 connections gives 500 a second per instance.
// Simplifications: compute is the only capacity unit parameter modelled (not throughput or persistent connections);
// the autoscaler is shown as one step from the steady instance count to the count the burst needs, after three to
// five minutes, although instances are added in groups; requests above capacity while it scales are counted as at
// risk (latency or loss), not followed further; behind Load Balancer one rule for port 443 targets the web pool, so
// every /video/* request reaches a web server that does not serve it; backend servers are assumed large enough.

export interface AzlbSetup { front: string; min: number; burst: number }

export const AZLB_BASE = 1000
export const AZLB_VIDEO_PERCENT = 30
export const AZLB_PER_CU = 50
export const AZLB_CU_PER_INSTANCE = 10
export const AZLB_PER_INSTANCE = AZLB_PER_CU * AZLB_CU_PER_INSTANCE
export const AZLB_MAX = 10
export const AZLB_SCALE_MINUTES = '3 to 5'

export function azlbParams(params: Params): AzlbSetup {
  return { front: String(p(params, 'front', 'agw')), min: Number(p(params, 'min', 2)), burst: Number(p(params, 'burst', '1')) }
}

export function azlbOutcome(s: AzlbSetup) {
  const gateway = s.front !== 'lb'
  const rate = AZLB_BASE * s.burst
  const video = Math.round((rate * AZLB_VIDEO_PERCENT) / 100)
  const web = rate - video
  const min = Math.min(AZLB_MAX, Math.max(0, Math.round(s.min)))
  const steady = Math.ceil(AZLB_BASE / AZLB_PER_INSTANCE)
  const before = Math.max(min, steady)
  const needed = Math.ceil(rate / AZLB_PER_INSTANCE)
  const after = Math.min(AZLB_MAX, Math.max(before, needed))
  return {
    gateway, rate, video, web, min, steady, needed,
    before: gateway ? before : 0,
    after: gateway ? after : 0,
    added: gateway ? after - before : 0,
    capacityBefore: gateway ? before * AZLB_PER_INSTANCE : 0,
    capacityAfter: gateway ? after * AZLB_PER_INSTANCE : 0,
    overScaling: gateway ? Math.max(0, rate - before * AZLB_PER_INSTANCE) : 0,
    overAfter: gateway ? Math.max(0, rate - after * AZLB_PER_INSTANCE) : 0,
    reserved: gateway ? min * AZLB_CU_PER_INSTANCE : 0,
    hashed: gateway ? 0 : rate,
    wrongPool: gateway ? 0 : video,
    webPool: gateway ? web : rate,
    videoPool: gateway ? video : 0,
  }
}

/** Each cycle: one second of requests, then health probes and the autoscaler, then a pause. */
export function azlbCycle(round: number, ctx: SimContext) {
  const s = azlbParams(ctx.params)
  const o = azlbOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  const front = o.gateway ? 'agw' : 'lb'
  if (turn === 0) {
    ctx.emit({ hops: ['clients', front], color: COLORS.request, tag: `${o.rate} req/s` })
    if (o.gateway) {
      const hot = o.overScaling > 0
      ctx.emit({ hops: ['agw', 'web'], color: hot ? COLORS.miss : COLORS.request, tag: `${o.web}/s to /*`, back: true, backColor: COLORS.hit, delay: 0.4 })
      ctx.emit({ hops: ['agw', 'video'], color: hot ? COLORS.miss : COLORS.request, tag: `${o.video}/s /video/*`, back: true, backColor: COLORS.hit, delay: 0.55 })
      if (hot) ctx.emit({ hops: ['agw', 'clients'], color: COLORS.error, tag: `${o.overScaling}/s above capacity`, reply: true, delay: 1 })
      ctx.log('agw', `${o.before} instance${o.before === 1 ? '' : 's'} x ${AZLB_PER_INSTANCE} = ${o.capacityBefore} connections/s for ${o.rate}/s${hot ? `: ${o.overScaling}/s at risk of latency or loss` : ''}`, hot ? 'err' : 'ok')
      ctx.log('video', `path rule /video/* sends ${o.video} req/s to the video pool`, 'info')
    } else {
      ctx.emit({ hops: ['lb', 'web'], color: COLORS.request, tag: `${o.rate}/s by hash`, back: true, backColor: COLORS.hit, delay: 0.4 })
      ctx.emit({ hops: ['web', 'lb'], color: COLORS.error, tag: `${o.wrongPool}/s 404 /video`, reply: true, delay: 1 })
      ctx.log('lb', `rule: port 443 to the web pool; flows spread by five-tuple hash, the URL path is never read`, 'warn')
      ctx.log('web', `${o.wrongPool} req/s for /video/* reach web servers that do not serve video: 404`, 'err')
    }
  } else if (o.gateway) {
    ctx.emit({ hops: ['agw', 'web'], color: COLORS.sync, tag: 'health probe', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['agw', 'video'], color: COLORS.sync, tag: 'health probe', back: true, backColor: COLORS.hit, delay: 0.2 })
    if (o.added) ctx.log('agw', `autoscale: ${o.before} -> ${o.after} instances, ready in about ${AZLB_SCALE_MINUTES} minutes`, 'warn')
    else ctx.log('agw', `${o.before} instances cover ${o.rate} req/s; minimum ${o.min} reserves ${o.reserved} capacity units`, 'info')
    if (o.overAfter) ctx.log('agw', `maximum instance count ${AZLB_MAX} reached: ${o.overAfter}/s still above capacity after scaling`, 'err')
  } else {
    ctx.emit({ hops: ['lb', 'web'], color: COLORS.sync, tag: 'health probe', back: true, backColor: COLORS.hit })
    ctx.log('lb', `passthrough: TLS ends on the web servers; no gateway instances to scale`, 'info')
  }
  return 1.3
}

export function azlbStats(ctx: SimContext): Stat[] {
  const s = azlbParams(ctx.params)
  const o = azlbOutcome(s)
  const idle = (node: string, label: string): Stat => ({ node, label, value: 'not in use', num: 0, tone: 'neutral' })
  const gw: Stat[] = o.gateway
    ? [
        { node: 'agw', label: 'At risk while scaling', value: `${o.overScaling}/s`, num: o.overScaling, tone: o.overScaling ? 'bad' : 'good' },
        { node: 'agw', label: 'Instances before burst', value: String(o.before), num: o.before },
        { node: 'agw', label: 'Instances after scaling', value: String(o.after), num: o.after },
        { node: 'agw', label: 'Still over after scaling', value: `${o.overAfter}/s`, num: o.overAfter, tone: o.overAfter ? 'bad' : 'good' },
        { node: 'agw', label: 'Reserved capacity units', value: String(o.reserved), num: o.reserved },
      ]
    : [
        { node: 'agw', label: 'At risk while scaling', value: '0/s', num: 0, tone: 'neutral' },
        idle('agw', 'Instances before burst'),
        idle('agw', 'Instances after scaling'),
        { node: 'agw', label: 'Still over after scaling', value: '0/s', num: 0, tone: 'neutral' },
        { node: 'agw', label: 'Reserved capacity units', value: '0', num: 0, tone: 'neutral' },
      ]
  return [
    ...gw,
    o.gateway ? idle('lb', 'Spread by five-tuple hash') : { node: 'lb', label: 'Spread by five-tuple hash', value: `${o.hashed}/s`, num: o.hashed },
    { node: 'web', label: 'Sent to the wrong pool', value: `${o.wrongPool}/s`, num: o.wrongPool, tone: o.wrongPool ? 'bad' : 'good' },
    { node: 'web', label: 'Web pool requests', value: `${o.webPool}/s`, num: o.webPool },
    { node: 'video', label: 'Video pool requests', value: `${o.videoPool}/s`, num: o.videoPool, tone: o.videoPool ? 'good' : 'bad' },
    { node: 'clients', label: 'Requests', value: `${o.rate}/s`, num: o.rate },
  ]
}

export function azlbConfig(ctx: SimContext): ConfigFile[] {
  const s = azlbParams(ctx.params)
  const o = azlbOutcome(s)
  return [
    o.gateway
      ? { node: 'agw', path: 'application gateway shop-agw (Standard_v2)', text: `autoscaleConfiguration:\n  minCapacity: ${o.min}   # reserves ${o.reserved} capacity units\n  maxCapacity: ${AZLB_MAX}\nurlPathMap:\n  /video/*  -> video-pool\n  default   -> web-pool` }
      : { node: 'lb', path: 'load balancer shop-lb (Standard)', text: `loadBalancingRules:\n- frontendPort: 443\n  backendPort: 443\n  backendAddressPool: web-pool\n  loadDistribution: Default   # five-tuple hash` },
    {
      node: 'clients', path: 'this example',
      text: o.gateway
        ? `${o.rate} req/s (${o.video} for /video/*), one TLS connection each\n${AZLB_CU_PER_INSTANCE} compute units x ${AZLB_PER_CU} = ${AZLB_PER_INSTANCE} connections/s per instance\nbefore the burst: ${o.before} instances = ${o.capacityBefore}/s\nafter ${AZLB_SCALE_MINUTES} min: ${o.after} instances = ${o.capacityAfter}/s\nabove capacity while scaling: ${o.overScaling}/s`
        : `${o.rate} req/s (${o.video} for /video/*)\nall flows to the web pool by five-tuple hash\n${o.wrongPool} req/s for /video/* answered 404`,
    },
  ]
}
