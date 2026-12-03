import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Cloud cost: one month of a workload under different pricing choices ──
//
// A month is 730 hours. The workload: 20 servers that run all the time (the base), 10 more for 8 hours each day
// (the daytime peak), 30 batch servers for 4 hours each night, and 10 development servers that are needed about 50
// hours a week. Costs are in server-hours at the On-Demand rate, so 100% is everything On-Demand. A Savings Plan
// covering the base is modelled at 50% off and Spot at 70% off; AWS quotes "up to" 72% and 90%, and real discounts
// depend on term, payment and instance type, so both are assumptions. Spot can be interrupted with a two-minute
// notice, so batch jobs must checkpoint. Development servers can be stopped outside working hours.

export const HOURS = 730
export const SP_OFF = 0.5
export const SPOT_OFF = 0.7
export interface CostSetup { base: string; batch: string; dev: string }

export function costParams(params: Params): CostSetup {
  return {
    base: String(p(params, 'base', 'od')),
    batch: String(p(params, 'batch', 'od')),
    dev: String(p(params, 'dev', 'always')),
  }
}

export function costOutcome(s: CostSetup) {
  const base = 20 * HOURS
  const peak = 10 * 8 * 30
  const batch = 30 * 4 * 30
  const devHours = s.dev === 'stop' ? Math.round(10 * (50 / 168) * HOURS) : 10 * HOURS
  const odTotal = base + peak + batch + 10 * HOURS
  const baseCost = s.base === 'sp' ? base * (1 - SP_OFF) : base
  const batchCost = s.batch === 'spot' ? batch * (1 - SPOT_OFF) : batch
  const total = baseCost + peak + batchCost + devHours
  return {
    base, peak, batch, devHours, odTotal,
    baseCost, batchCost,
    total: Math.round(total),
    pct: Math.round((total / odTotal) * 100),
    saved: Math.round(odTotal - total),
    devShare: Math.round((devHours / total) * 100),
    spotRisk: s.batch === 'spot',
  }
}

/** Server-hours flow to the bill; each pricing choice discounts its part. */
export function costCycle(round: number, ctx: SimContext) {
  const s = costParams(ctx.params)
  const o = costOutcome(s)
  ctx.emit({ hops: ['base', 'bill'], color: s.base === 'sp' ? COLORS.hit : COLORS.request, tag: `${o.base.toLocaleString('en-GB')} h${s.base === 'sp' ? ', Savings Plan' : ''}` })
  ctx.emit({ hops: ['peak', 'bill'], color: COLORS.request, tag: `${o.peak.toLocaleString('en-GB')} h On-Demand`, delay: 0.3 })
  ctx.emit({ hops: ['batch', 'bill'], color: s.batch === 'spot' ? COLORS.hit : COLORS.request, tag: `${o.batch.toLocaleString('en-GB')} h${s.batch === 'spot' ? ', Spot' : ''}`, delay: 0.6 })
  ctx.emit({ hops: ['dev', 'bill'], color: s.dev === 'stop' ? COLORS.hit : COLORS.miss, tag: `${o.devHours.toLocaleString('en-GB')} h dev`, delay: 0.9 })
  if (o.spotRisk && round % 3 === 2) {
    ctx.emit({ hops: ['bill', 'batch'], color: COLORS.error, tag: 'interruption: 2 min notice', delay: 1.3 })
    ctx.log('batch', 'a Spot instance is reclaimed with two minutes notice; the job resumes from its last checkpoint', 'warn')
  }
  ctx.log('bill', `${o.pct}% of the all-On-Demand bill (${o.total.toLocaleString('en-GB')} of ${o.odTotal.toLocaleString('en-GB')} server-hours)`, 'info')
  return 2.6
}

export function costStats(ctx: SimContext): Stat[] {
  const s = costParams(ctx.params)
  const o = costOutcome(s)
  return [
    { node: 'bill', label: 'Bill vs all On-Demand', value: `${o.pct}%`, num: o.pct, tone: o.pct < 70 ? 'good' : 'neutral' },
    { node: 'bill', label: 'Server-hours saved', value: o.saved.toLocaleString('en-GB'), num: o.saved },
    { node: 'base', label: 'Base cost', value: `${Math.round(o.baseCost).toLocaleString('en-GB')} h`, num: o.baseCost },
    { node: 'batch', label: 'Batch cost', value: `${Math.round(o.batchCost).toLocaleString('en-GB')} h`, num: o.batchCost },
    { node: 'dev', label: 'Dev servers share', value: `${o.devShare}%`, num: o.devShare, tone: o.devShare > 15 ? 'bad' : 'neutral' },
    { node: 'batch', label: 'Can be interrupted', value: o.spotRisk ? 'yes, 2 min notice' : 'no', num: o.spotRisk ? 1 : 0, tone: o.spotRisk ? 'bad' : 'neutral' },
  ]
}

export function costConfig(ctx: SimContext): ConfigFile[] {
  const s = costParams(ctx.params)
  const o = costOutcome(s)
  return [
    { node: 'bill', path: 'month', text: `base 20 x 730 h = ${o.base.toLocaleString('en-GB')} h: ${s.base === 'sp' ? `Savings Plan, ${SP_OFF * 100}% off (assumed)` : 'On-Demand'}\npeak 10 x 8 h x 30 = ${o.peak.toLocaleString('en-GB')} h: On-Demand\nbatch 30 x 4 h x 30 = ${o.batch.toLocaleString('en-GB')} h: ${s.batch === 'spot' ? `Spot, ${SPOT_OFF * 100}% off (assumed)` : 'On-Demand'}\ndev: ${o.devHours.toLocaleString('en-GB')} h (${s.dev === 'stop' ? 'stopped outside 50 h a week' : 'always on'})` },
    { node: 'base', path: 'result', text: `bill: ${o.total.toLocaleString('en-GB')} On-Demand-equivalent server-hours\n= ${o.pct}% of ${o.odTotal.toLocaleString('en-GB')}` },
  ]
}
