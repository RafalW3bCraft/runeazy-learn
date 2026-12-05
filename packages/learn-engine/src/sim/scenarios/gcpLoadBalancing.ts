import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A global external Application Load Balancer: capacity-based distribution across regions ──
//
// Cloud Load Balancing documentation (request distribution for external Application Load Balancers, backend services
// overview, advanced load balancing optimizations): in Premium Tier the load balancer's one IP address is global
// anycast, advertised from all of Google's points of presence, and a request enters at the Google Front End (GFE)
// nearest the client. First-layer GFEs choose the closest region (by network round-trip time) among the regions
// that have backends with capacity, and can spill requests to other regions when all backends in the first-choice
// region are at capacity. A backend's capacity comes from its balancing mode (RATE or UTILIZATION for an
// Application Load Balancer), its target capacity and its capacity scaler: with max-rate-per-instance X and N
// instances the target is N * X requests a second, and a scaler of 0 drains the backend while 0.1 to 1.0 use that
// share of it. The target is not a circuit breaker: when every backend is at its target, new requests are
// distributed by overfilling proportionally, so each region runs the same percentage over its target.
//
// This example's numbers: 1,200 requests a second from three groups of users; one backend service with an instance
// group in us-central1, europe-west1 and asia-east1, RATE mode at 100 requests a second per instance; the closeness
// order (Europe: europe-west1, us-central1, asia-east1; North America: us-central1, europe-west1, asia-east1;
// Asia: asia-east1, us-central1, europe-west1). Simplifications: one zone per region, so the distribution between
// zones (WATERFALL_BY_REGION inside the region, SPRAY_TO_REGION, WATERFALL_BY_ZONE) is not modelled; the steady
// state is shown, not the delay while GFEs learn about capacity; a region whose backends fail their health checks
// is treated like a drained one (scaler 0), which is what auto-capacity draining does, although Google notes that
// spillover on failed health checks does not cover every pair of regions and recommends draining; overflow is
// handed out region by region in a fixed order.

export type GlbRegion = 'us' | 'eu' | 'asia'
export interface GlbSetup { users: string; instances: number; scaler: number }

export const GLB_TRAFFIC = 1200
export const GLB_RATE_PER_INSTANCE = 100
export const GLB_REGIONS: GlbRegion[] = ['us', 'eu', 'asia']
export const GLB_NAMES: Record<GlbRegion, string> = { us: 'us-central1', eu: 'europe-west1', asia: 'asia-east1' }
export const GLB_PLACES: Record<GlbRegion, string> = { us: 'North America', eu: 'Europe', asia: 'Asia' }
/** This example's order of closeness for the users nearest each region. */
export const GLB_NEAREST: Record<GlbRegion, GlbRegion[]> = { us: ['us', 'eu', 'asia'], eu: ['eu', 'us', 'asia'], asia: ['asia', 'us', 'eu'] }
const DEMAND: Record<string, Record<GlbRegion, number>> = {
  even: { us: 400, eu: 400, asia: 400 },
  europe: { us: 200, eu: 800, asia: 200 },
  asia: { us: 200, eu: 200, asia: 800 },
}

export function glbParams(params: Params): GlbSetup {
  return { users: String(p(params, 'users', 'even')), instances: Number(p(params, 'instances', 5)), scaler: Number(p(params, 'scaler', '1')) }
}

export function glbOutcome(s: GlbSetup) {
  const demand = DEMAND[s.users] ?? DEMAND.even
  const full = s.instances * GLB_RATE_PER_INSTANCE
  const capacity: Record<GlbRegion, number> = { us: full, eu: Math.round(full * s.scaler), asia: full }
  const total = capacity.us + capacity.eu + capacity.asia
  const above = Math.max(0, GLB_TRAFFIC - total)
  // What each region may be given: its target, or the same share over target everywhere when the world is full.
  const fill = {} as Record<GlbRegion, number>
  for (const r of GLB_REGIONS) fill[r] = above ? Math.round((capacity[r] * GLB_TRAFFIC) / total) : capacity[r]
  const local = {} as Record<GlbRegion, number>
  const load = {} as Record<GlbRegion, number>
  for (const r of GLB_REGIONS) load[r] = local[r] = Math.min(demand[r], fill[r])
  const moves: { from: GlbRegion; to: GlbRegion; rate: number }[] = []
  for (const from of ['eu', 'us', 'asia'] as GlbRegion[]) {
    let extra = demand[from] - local[from]
    for (const to of GLB_NEAREST[from].slice(1)) {
      const rate = Math.min(extra, fill[to] - load[to])
      if (rate <= 0) continue
      load[to] += rate
      extra -= rate
      moves.push({ from, to, rate })
    }
  }
  const servedLocal = local.us + local.eu + local.asia
  const pct = {} as Record<GlbRegion, number>
  for (const r of GLB_REGIONS) pct[r] = capacity[r] ? Math.round((load[r] * 100) / capacity[r]) : 0
  return {
    demand, capacity, total, load, local, pct, moves, above,
    servedLocal,
    localPct: Math.round((servedLocal * 100) / GLB_TRAFFIC),
    moved: GLB_TRAFFIC - servedLocal,
    overfill: above ? Math.round((GLB_TRAFFIC * 100) / total) : 100,
  }
}

/** Each cycle: one second of requests through the load balancer, then the overflow between regions, then a pause. */
export function glbCycle(round: number, ctx: SimContext) {
  const s = glbParams(ctx.params)
  const o = glbOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['users', 'lb'], color: COLORS.request, tag: `${GLB_TRAFFIC} req/s` })
    GLB_REGIONS.forEach((r, i) => {
      if (!o.local[r]) return
      const over = o.load[r] > o.capacity[r]
      ctx.emit({ hops: ['lb', r], color: COLORS.request, tag: `${o.local[r]}/s local`, back: true, backColor: over ? COLORS.miss : COLORS.hit, delay: 0.4 + i * 0.15 })
    })
    if (o.above) ctx.log('lb', `every backend is at its target: ${GLB_TRAFFIC} req/s for ${o.total} req/s of capacity, overfilling each region to ${o.overfill}% of target`, 'err')
    else ctx.log('lb', `${o.servedLocal} of ${GLB_TRAFFIC} req/s served in the region closest to the user (${o.localPct}%)`, o.moved ? 'warn' : 'ok')
    if (!o.capacity.eu) ctx.log('eu', `capacityScaler 0: ${GLB_NAMES.eu} is drained and receives no new requests`, 'warn')
  } else {
    o.moves.forEach((m, i) => {
      ctx.emit({ hops: ['lb', m.to], color: o.above ? COLORS.miss : COLORS.sync, tag: `+${m.rate}/s from ${GLB_PLACES[m.from]}`, back: true, backColor: o.above ? COLORS.miss : COLORS.hit, delay: i * 0.3 })
      ctx.log(m.to, `${m.rate} req/s from users nearest ${GLB_NAMES[m.from]}: ${o.capacity[m.from] ? 'that region is at its target' : 'that region is drained'}`, 'warn')
    })
    for (const r of GLB_REGIONS) if (o.capacity[r]) ctx.log(r, `${o.load[r]} req/s for a target of ${o.capacity[r]} req/s (${o.pct[r]}%)`, o.load[r] > o.capacity[r] ? 'err' : 'info')
  }
  return 1.3
}

export function glbStats(ctx: SimContext): Stat[] {
  const s = glbParams(ctx.params)
  const o = glbOutcome(s)
  const region = (r: GlbRegion): Stat => ({
    node: r, label: `${GLB_NAMES[r]} load`, value: `${o.load[r]}/s of ${o.capacity[r]}`, num: o.load[r],
    tone: o.load[r] > o.capacity[r] ? 'bad' : o.capacity[r] ? 'good' : 'neutral',
  })
  return [
    { node: 'lb', label: 'Sent to another region', value: `${o.moved}/s`, num: o.moved, tone: o.moved ? 'neutral' : 'good' },
    { node: 'lb', label: 'Served in closest region', value: `${o.localPct}%`, num: o.localPct },
    { node: 'lb', label: 'Above target capacity', value: `${o.above}/s`, num: o.above, tone: o.above ? 'bad' : 'good' },
    region('us'), region('eu'), region('asia'),
    { node: 'users', label: 'Requests', value: `${GLB_TRAFFIC}/s`, num: GLB_TRAFFIC },
  ]
}

export function glbConfig(ctx: SimContext): ConfigFile[] {
  const s = glbParams(ctx.params)
  const o = glbOutcome(s)
  const backend = (r: GlbRegion, scaler: number) =>
    `- group: zones/${GLB_NAMES[r]}-b/instanceGroups/web-${r}\n  balancingMode: RATE\n  maxRatePerInstance: ${GLB_RATE_PER_INSTANCE}\n  capacityScaler: ${scaler.toFixed(1)}   # ${s.instances} instances -> ${o.capacity[r]} req/s`
  return [
    { node: 'lb', path: 'backend service web (global)', text: `loadBalancingScheme: EXTERNAL_MANAGED\nprotocol: HTTP\nbackends:\n${backend('us', 1)}\n${backend('eu', s.scaler)}\n${backend('asia', 1)}` },
    {
      node: 'users', path: 'this example',
      text: `users: North America ${o.demand.us}, Europe ${o.demand.eu}, Asia ${o.demand.asia} req/s\ncapacity: ${o.capacity.us} + ${o.capacity.eu} + ${o.capacity.asia} = ${o.total} req/s\nserved in the closest region: ${o.servedLocal} req/s\nsent to another region: ${o.moved} req/s\nabove target capacity: ${o.above} req/s`,
    },
  ]
}
