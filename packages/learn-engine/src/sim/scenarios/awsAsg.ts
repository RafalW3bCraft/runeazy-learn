import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── EC2 Auto Scaling target tracking under a traffic jump ──
//
// Amazon EC2 Auto Scaling User Guide: a target tracking policy keeps a metric such as average CPU near a target, like
// a thermostat, adding instances proportionally and rounding up; it scales in more gradually. EC2 metrics are
// published every five minutes by default and every minute with detailed monitoring, which AWS recommends for faster
// response. A new instance is not counted in the group's metrics until its warmup ends (300 seconds is the suggested
// starting value). Warm pools keep pre-initialised instances, for example stopped, to cut the latency of scaling out
// an application with a long boot. Here traffic jumps from 600 to 1,500 requests a second; each instance serves 100
// a second at 100% CPU. The policy reacts after one metric period (a simplification: CloudWatch alarms need their
// datapoints), and a new instance serves after 4 minutes from cold or 1 minute from the warm pool: this example's
// times.

export interface AsgSetup { target: number; detailed: boolean; warm: boolean }

export const ASG_BEFORE = 600
export const ASG_AFTER = 1500
export const ASG_PER_INSTANCE = 100
export const ASG_BOOT_COLD = 4
export const ASG_BOOT_WARM = 1

export function asgParams(params: Params): AsgSetup {
  return { target: Number(p(params, 'target', '50')), detailed: Boolean(p(params, 'detailed', false)), warm: Boolean(p(params, 'warm', false)) }
}

export function asgOutcome(s: AsgSetup) {
  const perInstance = ASG_PER_INSTANCE * (s.target / 100) // requests a second at the target CPU
  const before = Math.ceil(ASG_BEFORE / perInstance)
  const after = Math.ceil(ASG_AFTER / perInstance)
  const period = s.detailed ? 1 : 5
  const boot = s.warm ? ASG_BOOT_WARM : ASG_BOOT_COLD
  const capacity = before * ASG_PER_INSTANCE
  return {
    before, after, period, boot,
    minutes: period + boot,
    dropped: Math.max(0, ASG_AFTER - capacity),
    load: Math.round((ASG_AFTER / capacity) * 100),
    cpuBefore: Math.round((ASG_BEFORE / capacity) * 100),
  }
}

/** One simulated minute per cycle from the jump until the new instances serve, then a pause. */
export function asgCycle(round: number, ctx: SimContext) {
  const s = asgParams(ctx.params)
  const o = asgOutcome(s)
  const t = round % (o.minutes + 3)
  if (t > o.minutes + 1) return 1.4
  const short = t < o.minutes
  ctx.emit({ hops: ['users', 'alb'], color: COLORS.request, tag: `${ASG_AFTER} req/s` })
  ctx.emit({ hops: ['alb', 'fleet'], color: short ? COLORS.miss : COLORS.request, tag: short ? `${o.before} at ${o.load}%` : `${o.after} at ${s.target}%`, back: true, backColor: short ? COLORS.miss : COLORS.hit, delay: 0.4 })
  if (short && o.dropped) ctx.emit({ hops: ['alb', 'users'], color: COLORS.error, tag: `${o.dropped} req/s dropped`, reply: true, delay: 1 })
  if (t === 0) ctx.log('alb', `minute 0: traffic jumps from ${ASG_BEFORE} to ${ASG_AFTER} req/s; ${o.before} instances can serve ${o.before * ASG_PER_INSTANCE}`, 'warn')
  if (t === o.period) {
    ctx.emit({ hops: ['metrics', 'asg'], color: COLORS.sync, tag: `CPU ${Math.min(100, o.load)}% > ${s.target}%` })
    ctx.emit({ hops: ['asg', 'fleet'], color: COLORS.request, tag: `launch ${o.after - o.before}`, delay: 0.6 })
    ctx.log('asg', `minute ${t}: CPUUtilization above the ${s.target}% target; desired capacity ${o.before} -> ${o.after}`, 'info')
  }
  if (t === o.minutes) ctx.log('fleet', `minute ${t}: ${o.after - o.before} new instances ${s.warm ? 'from the warm pool ' : ''}serving; ${o.after} at about ${s.target}% CPU`, 'ok')
  return 1.2
}

export function asgStats(ctx: SimContext): Stat[] {
  const s = asgParams(ctx.params)
  const o = asgOutcome(s)
  return [
    { node: 'asg', label: 'Minutes short', value: String(o.minutes), num: o.minutes, tone: o.minutes > 2 ? 'bad' : 'good' },
    { node: 'users', label: 'Dropped per second', value: String(o.dropped), num: o.dropped, tone: o.dropped ? 'bad' : 'good' },
    { node: 'fleet', label: 'Instances', value: `${o.before} -> ${o.after}`, num: o.after },
    { node: 'alb', label: 'Load while short', value: `${o.load}%`, num: o.load, tone: o.load > 100 ? 'bad' : 'good' },
    { node: 'metrics', label: 'Metric period', value: `${o.period} min`, num: o.period },
  ]
}

export function asgConfig(ctx: SimContext): ConfigFile[] {
  const s = asgParams(ctx.params)
  const o = asgOutcome(s)
  return [
    { node: 'asg', path: 'target tracking policy', text: `PredefinedMetricType: ASGAverageCPUUtilization\nTargetValue: ${s.target}.0\nDefaultInstanceWarmup: 300` },
    { node: 'fleet', path: 'this example', text: `${ASG_PER_INSTANCE} req/s per instance at 100% CPU\nbefore: ${o.before} instances at ${o.cpuBefore}%  ->  after: ${o.after}\nshort for ${o.period} min (metric) + ${o.boot} min (${s.warm ? 'warm pool' : 'cold launch'})` },
  ]
}
