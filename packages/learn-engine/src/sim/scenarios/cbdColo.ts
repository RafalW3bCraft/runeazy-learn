import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Colocation or your own data centre: capacity planning against lead time ──
//
// 37signals, in David Heinemeier Hansson's posts (world.hey.com/dhh, 2023 to 2025) and the 37signals Dev blog:
// - they run their own servers in rented cabinets in two data centres, Chicago and Ashburn, four cabinets each,
//   eight dedicated racks through Deft ("We stand to save $7m", Feb 2023; "The hardware ... has arrived", Apr 2023);
// - they "purposely over-provisioned" that space, so the new servers fit "without needing more space or power"
//   ("$7m", Feb 2023), and later put all the new hardware "into our existing data center racks and power limits"
//   ("ten million", Oct 2024);
// - Dell ships to the data centre, Deft's staff rack the machines, the IP addresses come online; "when we need more,
//   it still only takes a couple of weeks to show up" ("We have left the cloud", Jun 2023); an unplanned expansion
//   can be online "in a week or so"; "buy some powerful machines a fair step ahead of your growth curve, keep an eye
//   on usage" ("The Big Cloud Exit FAQ", Dec 2023);
// - "Nobody is building their own data centers" outside the hyperscalers and a handful of others: almost everyone
//   rents "a couple of cabinets or a room or a floor" at an operator such as Equinix (FAQ);
// - "each data center is capable of carrying the full load we need" (FAQ).
//
// The model is the reorder point of stock control applied to capacity: demand grows by a fixed share each month;
// when use of one site reaches the order point, more capacity is ordered; it arrives after the lead time. Months from
// order to full = ln(100 / order%) / ln(1 + growth). If that is shorter than the lead time, demand outruns capacity
// for the difference. The latest safe order point is 100 / (1 + growth)^lead.
// Simplifications, all this example's: growth is smooth and compounding; use is measured against one site, since
// each site must carry the full load; the lead time for servers into spare racks is 0.5 months (37signals' "a couple
// of weeks"); a new cage in a colocation facility takes 3 months and a new building 24 months, round figures of this
// example, not published ones; the delivery doubles the site's capacity (idle after delivery stops at 0); servers-into-racks assumes the rented
// cabinets still have space and power; demand that does not fit is counted as months out of capacity, not as lost
// requests. Cost, power engineering and the rack-space ceiling itself are not modelled.

export type CbcoloSource = 'racks' | 'cage' | 'build'
export interface CbcoloSetup { source: CbcoloSource; growth: number; order: number }

/** Months from order to capacity in service. Only 'racks' comes from 37signals ("a couple of weeks"). */
export const CBCOLO_LEAD: Record<CbcoloSource, number> = { racks: 0.5, cage: 3, build: 24 }
export const CBCOLO_NAME: Record<CbcoloSource, string> = {
  racks: 'servers into spare racks',
  cage: 'a new cage in the facility',
  build: 'a new building of our own',
}

export function cbcoloParams(params: Params): CbcoloSetup {
  const s = String(p(params, 'source', 'racks'))
  return {
    source: (s === 'cage' || s === 'build' ? s : 'racks') as CbcoloSource,
    growth: Number(p(params, 'growth', 3)),
    order: Number(p(params, 'order', 80)),
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function cbcoloOutcome(s: CbcoloSetup) {
  const lead = CBCOLO_LEAD[s.source]
  const rate = 1 + s.growth / 100
  const toFullRaw = Math.log(100 / s.order) / Math.log(rate)
  const shortRaw = Math.max(0, lead - toFullRaw)
  const atDelivery = s.order * rate ** lead
  const latestSafe = Math.floor(100 / rate ** lead)
  const short = r1(shortRaw)
  return {
    ...s,
    lead,
    toFull: r1(toFullRaw),
    short,
    ok: short === 0,
    atDelivery: Math.round(atDelivery),
    latestSafe,
    headroom: 100 - s.order,
    /** This example's: the delivery doubles the site's capacity. */
    idleAfter: Math.max(0, Math.round(100 - atDelivery / 2)),
  }
}

/** One planning round per cycle: traffic on the racks, the planner reads use, orders, and the delivery lands. */
export function cbcoloCycle(round: number, ctx: SimContext) {
  const s = cbcoloParams(ctx.params)
  const o = cbcoloOutcome(s)
  const step = round % 3
  if (step === 0) {
    ctx.emit({ hops: ['demand', 'racks'], color: COLORS.request, tag: `+${s.growth}% a month`, back: true, backColor: COLORS.hit, backTag: 'served' })
    ctx.emit({ hops: ['plan', 'racks'], color: COLORS.sync, tag: 'read use', back: true, backTag: `${s.order}% used`, delay: 0.4 })
    ctx.log('racks', `use reaches ${s.order}%: ${o.toFull} months of growth left before full`, 'info')
  } else if (step === 1) {
    ctx.emit({ hops: ['plan', 'supply'], color: COLORS.request, tag: `order: ${CBCOLO_NAME[s.source]}` })
    ctx.log('plan', `order placed at ${s.order}% use; lead time ${o.lead} months`, 'info')
  } else {
    ctx.emit({ hops: ['supply', 'racks'], color: o.ok ? COLORS.hit : COLORS.miss, tag: `in service after ${o.lead} months`, delay: 0.2 })
    if (o.ok) {
      ctx.emit({ hops: ['demand', 'racks'], color: COLORS.request, tag: 'more customers', back: true, backColor: COLORS.hit, backTag: 'served', delay: 0.6 })
      ctx.log('racks', `capacity arrives at ${o.atDelivery}% use: in time`, 'ok')
    } else {
      ctx.emit({ hops: ['demand', 'racks'], color: COLORS.request, tag: 'more customers', dropAt: 1, dropTag: 'no capacity left', delay: 0.6 })
      ctx.log('racks', `full after ${o.toFull} months, delivery at ${o.lead}: ${o.short} months out of capacity`, 'err')
    }
  }
  return 1.8
}

export function cbcoloStats(ctx: SimContext): Stat[] {
  const s = cbcoloParams(ctx.params)
  const o = cbcoloOutcome(s)
  return [
    { node: 'demand', label: 'Months out of capacity', value: String(o.short), num: o.short, tone: o.ok ? 'good' : 'bad', failure: o.ok ? undefined : 'Demand outgrows the site before new capacity arrives' },
    { node: 'demand', label: 'Demand growth', value: `${s.growth}% a month`, num: s.growth },
    { node: 'plan', label: 'Months from order to full', value: String(o.toFull), num: o.toFull },
    { node: 'plan', label: 'Headroom held', value: `${o.headroom}%`, num: o.headroom },
    { node: 'plan', label: 'Latest safe order point', value: `${o.latestSafe}%`, num: o.latestSafe },
    { node: 'supply', label: 'Lead time', value: `${o.lead} months`, num: o.lead },
    { node: 'racks', label: 'Use when delivered', value: `${o.atDelivery}%`, num: o.atDelivery, tone: o.atDelivery > 100 ? 'bad' : 'good' },
    { node: 'racks', label: 'Idle after delivery', value: `${o.idleAfter}%`, num: o.idleAfter },
  ]
}

export function cbcoloConfig(ctx: SimContext): ConfigFile[] {
  const s = cbcoloParams(ctx.params)
  const o = cbcoloOutcome(s)
  return [{
    node: 'plan',
    path: 'capacity plan (this example)',
    text: [
      `next capacity: ${CBCOLO_NAME[s.source]}, ${o.lead} months`,
      `demand growth: ${s.growth}% a month, compounding`,
      `order at: ${s.order}% of one site (headroom ${o.headroom}%)`,
      `order to full: ln(100/${s.order}) / ln(${(1 + s.growth / 100).toFixed(2)}) = ${o.toFull} months`,
      `latest safe order point: 100 / ${(1 + s.growth / 100).toFixed(2)}^${o.lead} = ${o.latestSafe}%`,
    ].join('\n'),
  }, {
    node: 'racks',
    path: 'site',
    text: [
      'each site carries the full load',
      `use when delivered: ${o.atDelivery}%${o.ok ? '' : ' (over 100: out of capacity)'}`,
      `months out of capacity: ${o.short}`,
      `idle right after delivery: ${o.idleAfter}% (the delivery doubles capacity)`,
    ].join('\n'),
  }]
}
