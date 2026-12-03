import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Lock-in: what it takes to move a workload from one cloud to another place ──
//
// Data has to cross a network: at a sustained rate R, D bytes take D x 8 / R seconds. Rates offered: 10 and 100 Gb/s,
// and 500 Gb/s, about the peak Dropbox reached (over half a terabit per second) moving its data in-house. The data sizes are 37signals'
// 8 PB in S3 and Dropbox's roughly 500 PB of user data, plus a 50 TB case. Since March 2024 AWS waives data transfer
// out charges for customers leaving, on request through support, as credits; this model does not price transfer.
// Services the application calls through provider-specific APIs must be rewritten or replaced; the model counts
// such services and assumes 4 engineer-weeks each, an illustration. Services on open interfaces (Postgres, S3-
// compatible storage, Kubernetes) are assumed to move without code changes.

export const DATA_TB: Record<string, number> = { small: 50, signals: 8000, dropbox: 500000 }
export const WEEKS_PER_SERVICE = 4
export interface LockSetup { data: string; link: number; proprietary: number }

export function lockParams(params: Params): LockSetup {
  return {
    data: String(p(params, 'data', 'signals')),
    link: Number(p(params, 'link', 10)),
    proprietary: Number(p(params, 'proprietary', 0)),
  }
}

export function lockOutcome(s: LockSetup) {
  const tb = DATA_TB[s.data] ?? DATA_TB.signals
  const seconds = (tb * 1e12 * 8) / (s.link * 1e9)
  const days = seconds / 86400
  return {
    tb,
    days: days < 10 ? Math.round(days * 10) / 10 : Math.round(days),
    timeLabel: days < 1 ? `${Math.round(days * 24 * 10) / 10} hours` : `${(days < 10 ? Math.round(days * 10) / 10 : Math.round(days)).toLocaleString('en-GB')} days`,
    years: Math.round((days / 365) * 10) / 10,
    rewriteWeeks: s.proprietary * WEEKS_PER_SERVICE,
    proprietary: s.proprietary,
  }
}

const sizeLabel = (tb: number) => (tb >= 1000 ? `${(tb / 1000).toLocaleString('en-GB')} PB` : `${tb} TB`)

/** Data crosses the link; proprietary services wait to be rewritten. */
export function lockCycle(round: number, ctx: SimContext) {
  const s = lockParams(ctx.params)
  const o = lockOutcome(s)
  ctx.emit({ hops: ['oldcloud', 'link', 'newhome'], color: COLORS.request, tag: `${sizeLabel(o.tb)} at ${s.link} Gb/s` })
  ctx.log('link', `${sizeLabel(o.tb)} at ${s.link} Gb/s takes ${o.timeLabel} of continuous transfer`, o.days > 90 ? 'warn' : 'info')
  if (o.proprietary > 0 && round % 2 === 1) {
    ctx.emit({ hops: ['app', 'oldcloud'], color: COLORS.miss, tag: `${o.proprietary} provider-only APIs`, delay: 0.6 })
    ctx.log('app', `${o.proprietary} services use provider-specific APIs: about ${o.rewriteWeeks} engineer-weeks to rewrite (assumed)`, 'warn')
  } else {
    ctx.emit({ hops: ['app', 'newhome'], color: COLORS.hit, tag: 'open interfaces', delay: 0.6 })
  }
  return 2.6
}

export function lockStats(ctx: SimContext): Stat[] {
  const s = lockParams(ctx.params)
  const o = lockOutcome(s)
  return [
    { node: 'oldcloud', label: 'Data to move', value: sizeLabel(o.tb), num: o.tb },
    { node: 'link', label: 'Transfer time', value: o.timeLabel, num: o.days, tone: o.days > 90 ? 'bad' : 'neutral' },
    { node: 'link', label: 'In years', value: String(o.years), num: o.years },
    { node: 'app', label: 'Services to rewrite', value: String(o.proprietary), num: o.proprietary, tone: o.proprietary ? 'bad' : 'good' },
    { node: 'app', label: 'Rewrite effort', value: `${o.rewriteWeeks} weeks`, num: o.rewriteWeeks },
  ]
}

export function lockConfig(ctx: SimContext): ConfigFile[] {
  const s = lockParams(ctx.params)
  const o = lockOutcome(s)
  return [
    { node: 'link', path: 'transfer', text: `${sizeLabel(o.tb)} x 8 bits / ${s.link} Gb/s\n= ${o.timeLabel}, running flat out\ntransfer-out charges: waived on request when leaving AWS (since 2024)` },
    { node: 'app', path: 'rewrite', text: `services on provider-specific APIs: ${o.proprietary}\nx ${WEEKS_PER_SERVICE} engineer-weeks each (assumed) = ${o.rewriteWeeks} weeks\nopen interfaces (Postgres, S3 API, Kubernetes): assumed to move as is` },
  ]
}
