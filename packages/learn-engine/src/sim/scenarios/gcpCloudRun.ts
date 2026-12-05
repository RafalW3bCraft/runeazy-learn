import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Cloud Run: concurrency per instance and the instance limits ──
//
// Cloud Run documentation (About concurrency; About instance autoscaling; Set maximum and minimum instances;
// Troubleshooting): one instance of a service processes several requests at once, up to its "maximum concurrent
// requests per instance": 80 by default (80 times the vCPUs when deployed with gcloud or Terraform), 1,000 at
// most, 1 for code that cannot run requests in parallel. The request-concurrency driver of the autoscaler computes
// instances = ceil((average concurrent requests / maximum concurrency) / concurrency target), and the target is
// 60% by default. Every revision has a maximum instances limit, 100 by default; when it is reached, requests pend
// for up to 3.5 times the average startup time or 10 seconds, whichever is greater, take a slot if one frees, and
// otherwise fail with HTTP 429. Minimum instances (0 by default) are kept running even when idle, and are billed.
//
// Here a menu API takes requests of 0.5 s each at a rate you set, with minimum instances fixed at 2: this example's
// numbers. Simplifications: the model is a steady state, so the pending queue is not timed and every request that
// finds no slot counts as a 429; only the request-concurrency driver scales (the CPU driver, adaptive concurrency
// tuning, on-demand scaling and the 10% tolerance band are left out); the limit is never exceeded, although Cloud
// Run may briefly exceed it; idle instances are counted as running minus the instances the formula asks for.

export interface GrunSetup { concurrency: number; max: number; rate: number }

export const GRUN_SECONDS = 0.5
export const GRUN_TARGET_PERCENT = 60
export const GRUN_MIN_INSTANCES = 2
export const GRUN_DEFAULT_CONCURRENCY = 80
export const GRUN_DEFAULT_MAX = 100
export const GRUN_PENDING_SECONDS = 10

export function grunParams(params: Params): GrunSetup {
  return {
    concurrency: Number(p(params, 'concurrency', String(GRUN_DEFAULT_CONCURRENCY))),
    max: Number(p(params, 'max', String(GRUN_DEFAULT_MAX))),
    rate: Number(p(params, 'rate', 600)),
  }
}

export function grunOutcome(s: GrunSetup) {
  const inFlight = s.rate * GRUN_SECONDS // requests being processed at once, if all were served
  // the autoscaler's request-concurrency formula, in whole numbers to avoid rounding noise
  const wanted = Math.ceil((inFlight * 100) / (s.concurrency * GRUN_TARGET_PERCENT))
  const running = Math.min(s.max, Math.max(GRUN_MIN_INSTANCES, wanted))
  const slots = running * s.concurrency
  const busy = Math.min(inFlight, slots)
  const served = busy / GRUN_SECONDS
  return {
    inFlight, wanted, running, slots, busy, served,
    refused: s.rate - served,
    use: Math.round((busy * 100) / slots),
    idle: Math.max(0, running - wanted),
    capped: wanted > s.max,
  }
}

/** Each cycle: a second of requests through the service, then the autoscaler's sum, then a pause. */
export function grunCycle(round: number, ctx: SimContext) {
  const s = grunParams(ctx.params)
  const o = grunOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    if (s.rate) ctx.emit({ hops: ['users', 'service'], color: COLORS.request, tag: `${s.rate} req/s`, back: !o.refused, backColor: COLORS.hit })
    if (o.busy) ctx.emit({ hops: ['service', 'instances'], color: o.refused ? COLORS.miss : COLORS.request, tag: `${o.busy} of ${o.slots} slots`, back: true, backColor: COLORS.hit, delay: 0.4 })
    if (o.refused) ctx.emit({ hops: ['service', 'users'], color: COLORS.error, tag: `${o.refused}/s 429`, reply: true, delay: 1 })
    ctx.log('service', o.refused
      ? `429 The request was aborted because there was no available instance: ${o.refused} req/s after pending up to ${GRUN_PENDING_SECONDS} s`
      : s.rate ? `${s.rate} req/s served by ${o.running} instances, ${o.use}% of their slots busy` : `no requests: ${o.running} minimum instances stay running`, o.refused ? 'err' : 'ok')
  } else {
    ctx.emit({ hops: ['service', 'autoscaler'], color: COLORS.sync, tag: `${o.inFlight} in flight` })
    ctx.emit({ hops: ['autoscaler', 'instances'], color: o.capped ? COLORS.miss : COLORS.sync, tag: o.capped ? `want ${o.wanted}, limit ${s.max}` : `run ${o.running}`, delay: 0.5 })
    if (o.idle) {
      ctx.emit({ hops: ['autoscaler', 'warm'], color: COLORS.sync, tag: `keep ${o.idle} warm`, delay: 0.5 })
      ctx.log('warm', `${o.idle} idle: kept by minimum instances ${GRUN_MIN_INSTANCES}, billed while idle`, 'info')
    }
    ctx.log('autoscaler', `ceil(${o.inFlight} / (${s.concurrency} x 0.6)) = ${o.wanted} instances wanted; min ${GRUN_MIN_INSTANCES}, max ${s.max}: running ${o.running}`, o.capped ? 'warn' : 'info')
  }
  return 1.3
}

export function grunStats(ctx: SimContext): Stat[] {
  const s = grunParams(ctx.params)
  const o = grunOutcome(s)
  return [
    { node: 'service', label: '429 errors per second', value: String(o.refused), num: o.refused, tone: o.refused ? 'bad' : 'good' },
    { node: 'service', label: 'Served per second', value: String(o.served), num: o.served },
    { node: 'autoscaler', label: 'Instances wanted', value: String(o.wanted), num: o.wanted, tone: o.refused ? 'bad' : 'neutral' },
    { node: 'instances', label: 'Instances running', value: String(o.running), num: o.running },
    { node: 'instances', label: 'Slots busy', value: `${o.use}%`, num: o.use, tone: o.refused ? 'bad' : 'neutral' },
    { node: 'warm', label: 'Idle instances kept', value: String(o.idle), num: o.idle },
    { node: 'users', label: 'Requests', value: `${s.rate}/s`, num: s.rate },
  ]
}

export function grunConfig(ctx: SimContext): ConfigFile[] {
  const s = grunParams(ctx.params)
  const o = grunOutcome(s)
  return [
    { node: 'service', path: 'service.yaml (scaling settings)', text: `metadata:\n  annotations:\n    run.googleapis.com/minScale: '${GRUN_MIN_INSTANCES}'\n    run.googleapis.com/maxScale: '${s.max}'\nspec:\n  template:\n    spec:\n      containerConcurrency: ${s.concurrency}` },
    { node: 'autoscaler', path: 'this example', text: `${s.rate} req/s x ${GRUN_SECONDS} s = ${o.inFlight} requests in flight\nwanted: ceil(${o.inFlight} / (${s.concurrency} x 0.6)) = ${o.wanted}\nrunning: ${o.running} (min ${GRUN_MIN_INSTANCES}, max ${s.max}) = ${o.slots} slots\n429: ${o.refused}/s` },
  ]
}
