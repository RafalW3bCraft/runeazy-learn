import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── What a cloud is: owned capacity sized in advance versus capacity rented hour by hour ──
//
// A service is planned for an average of 1,000 requests a second. Demand follows a daily curve whose peak is 1.5 or
// 2 times its average (peak at 14:00, a cosine over 24 hours), multiplied by how far launch demand beat the plan:
// 1x, 5x (Niantic's worst-case estimate for Pokemon GO) or 50x (what Pokemon GO actually reached). Each server
// handles 100 requests a second (assumed). Owned servers are bought in advance, sized either for the planned peak or
// for 5 times it, and run all day. Cloud servers are added and removed each hour to keep them 80% busy (an assumed
// target), the NIST traits of on-demand self-service, rapid elasticity and measured service. Scale-up delay within
// the hour is not modelled.

export const PLAN_AVG = 1000
export const PER_SERVER = 100
export const TARGET = 0.8
export interface ElasticSetup { capacity: string; swing: number; surprise: number }

export function elasticParams(params: Params): ElasticSetup {
  return {
    capacity: String(p(params, 'capacity', 'own')),
    swing: Number(p(params, 'swing', 2)),
    surprise: Number(p(params, 'surprise', 1)),
  }
}

export function demandAt(h: number, swing: number, mult: number) {
  return PLAN_AVG * mult * (1 + (swing - 1) * Math.cos((2 * Math.PI * (h - 14)) / 24))
}

export function elasticOutcome(s: ElasticSetup) {
  const plannedPeak = PLAN_AVG * s.swing
  const owned = s.capacity === 'own' ? Math.ceil(plannedPeak / PER_SERVER) : s.capacity === 'own5' ? Math.ceil((5 * plannedPeak) / PER_SERVER) : 0
  let demandSum = 0, servedSum = 0, serverHours = 0, peakServers = 0, peakDemand = 0
  for (let h = 0; h < 24; h++) {
    const d = demandAt(h, s.swing, s.surprise)
    const n = owned || Math.ceil(d / (PER_SERVER * TARGET))
    demandSum += d
    servedSum += Math.min(d, n * PER_SERVER)
    serverHours += n
    peakServers = Math.max(peakServers, n)
    peakDemand = Math.max(peakDemand, d)
  }
  return {
    elastic: !owned, owned,
    peakServers, serverHours,
    peakDemand: Math.round(peakDemand),
    servedPct: Math.round((servedSum / demandSum) * 1000) / 10,
    utilPct: Math.round((servedSum / (serverHours * PER_SERVER)) * 100),
  }
}

/** Requests arrive; owned servers are fixed, cloud servers follow the demand. */
export function elasticCycle(round: number, ctx: SimContext) {
  const s = elasticParams(ctx.params)
  const o = elasticOutcome(s)
  const short = o.servedPct < 100
  ctx.emit({ hops: ['users', 'lb', 'servers'], color: short ? COLORS.miss : COLORS.hit, tag: `${o.peakDemand.toLocaleString('en-GB')} req/s at peak` })
  if (short) {
    ctx.emit({ hops: ['users', 'lb'], color: COLORS.error, tag: 'no capacity', delay: 0.5, dropAt: 1, dropTag: `${Math.round(100 - o.servedPct)}% turned away` })
    ctx.log('servers', `${o.owned} owned servers cannot carry ${o.peakDemand.toLocaleString('en-GB')} req/s; buying more takes weeks`, 'err')
  }
  if (o.elastic) {
    if (round % 2 === 0) ctx.emit({ hops: ['console', 'servers'], color: COLORS.sync, tag: `scale to ${o.peakServers} at 14:00`, delay: 0.8 })
    ctx.emit({ hops: ['servers', 'meter'], color: COLORS.request, tag: `${o.serverHours.toLocaleString('en-GB')} server-hours`, delay: 1.2 })
    ctx.log('meter', `billed for ${o.serverHours.toLocaleString('en-GB')} server-hours today; servers ${o.utilPct}% busy on average`, 'info')
  } else {
    ctx.log('meter', `${o.owned} servers all day: ${o.serverHours.toLocaleString('en-GB')} server-hours, ${o.utilPct}% busy on average`, o.utilPct < 50 ? 'warn' : 'info')
  }
  return 2.6
}

export function elasticStats(ctx: SimContext): Stat[] {
  const s = elasticParams(ctx.params)
  const o = elasticOutcome(s)
  return [
    { node: 'users', label: 'Peak demand', value: `${o.peakDemand.toLocaleString('en-GB')} req/s`, num: o.peakDemand },
    { node: 'lb', label: 'Requests served', value: `${o.servedPct}%`, num: o.servedPct, tone: o.servedPct < 100 ? 'bad' : 'good', ...(o.servedPct < 100 ? { failure: `${Math.round((100 - o.servedPct) * 10) / 10}% of the day's requests turned away` } : {}) },
    { node: 'servers', label: 'Servers at peak', value: String(o.peakServers), num: o.peakServers },
    { node: 'meter', label: 'Server-hours a day', value: o.serverHours.toLocaleString('en-GB'), num: o.serverHours },
    { node: 'servers', label: 'Average utilisation', value: `${o.utilPct}%`, num: o.utilPct, tone: o.utilPct < 50 ? 'bad' : 'neutral' },
  ]
}

export function elasticConfig(ctx: SimContext): ConfigFile[] {
  const s = elasticParams(ctx.params)
  const o = elasticOutcome(s)
  return [
    { node: 'users', path: 'demand', text: `planned average: ${PLAN_AVG.toLocaleString('en-GB')} req/s, peak ${s.swing}x at 14:00\nlaunch demand: ${s.surprise}x the plan\npeak now: ${o.peakDemand.toLocaleString('en-GB')} req/s` },
    { node: 'servers', path: 'capacity', text: o.elastic ? `cloud: each hour, demand / (${PER_SERVER} x ${TARGET * 100}%) servers\npeak: ${o.peakServers} servers` : `owned: ${o.owned} servers x ${PER_SERVER} req/s, all day\nsized for ${s.capacity === 'own5' ? '5x the' : 'the'} planned peak` },
    { node: 'meter', path: 'usage', text: `server-hours: ${o.serverHours.toLocaleString('en-GB')}\nserved: ${o.servedPct}%\naverage utilisation: ${o.utilPct}%` },
  ]
}
