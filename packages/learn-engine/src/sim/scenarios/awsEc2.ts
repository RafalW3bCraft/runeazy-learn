import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── EC2 burstable performance instances and CPU credits ──
//
// Amazon EC2 User Guide, burstable performance instances: one CPU credit is one vCPU at 100% for one minute; credits
// spent per minute = vCPUs x utilisation x 1 minute; t3.micro earns 12 credits an hour and accrues at most 288
// (2 vCPUs, 10% baseline per vCPU), t3.large 36 and 864 (2 vCPUs, 30%). In standard mode, an instance running low on
// accrued credits has its CPU gradually lowered to the baseline. T3 instances launch in unlimited mode by default and
// never receive launch credits: they can burst for as long as needed, and if average CPU over 24 hours exceeds the
// baseline the extra is billed at a flat rate per vCPU-hour. m5.large is a fixed-performance instance with 2 vCPUs.
// The instance has accrued its full balance overnight, and a sustained load then runs all day; the load is this
// example's, and the model applies the baseline at once where EC2 lowers CPU gradually.

export type Ec2Type = 't3.micro' | 't3.large' | 'm5.large'
export interface Ec2Setup { type: Ec2Type; demand: number; unlimited: boolean }

export const EC2_TYPES: Record<Ec2Type, { vcpus: number; earn: number; max: number; baseline: number; burstable: boolean }> = {
  't3.micro': { vcpus: 2, earn: 12, max: 288, baseline: 10, burstable: true },
  't3.large': { vcpus: 2, earn: 36, max: 864, baseline: 30, burstable: true },
  'm5.large': { vcpus: 2, earn: 0, max: 0, baseline: 100, burstable: false },
}

export function ec2Params(params: Params): Ec2Setup {
  return { type: p(params, 'type', 't3.micro') as Ec2Type, demand: Number(p(params, 'demand', 40)), unlimited: Boolean(p(params, 'unlimited', true)) }
}

const one = (x: number) => Math.round(x * 10) / 10

export function ec2Outcome(s: Ec2Setup) {
  const t = EC2_TYPES[s.type]
  const spend = t.vcpus * (s.demand / 100) * 60 // credits an hour
  const net = t.earn - spend
  if (!t.burstable) return { ...t, spend: 0, net: 0, lasts: null as number | null, delivered: s.demand, extra: 0, throttled: false }
  const lasts = net >= 0 ? null : one(t.max / -net) // hours from a full balance; null: never runs out
  const throttled = !s.unlimited && lasts !== null && lasts < 24
  const delivered = throttled ? t.baseline : s.demand
  // unlimited: the 24-hour average above the baseline is billed per vCPU-hour
  const extra = s.unlimited && s.demand > t.baseline ? one(((s.demand - t.baseline) / 100) * t.vcpus * 24) : 0
  return { ...t, spend: one(spend), net: one(net), lasts, delivered, extra, throttled }
}

/** One simulated hour per cycle: requests, credits earned and spent; the balance runs down, then the hour repeats. */
export function ec2Cycle(round: number, ctx: SimContext) {
  const s = ec2Params(ctx.params)
  const o = ec2Outcome(s)
  const hour = round % 12
  const balance = o.burstable ? Math.max(0, Math.round(o.max + o.net * hour * 2)) : 0
  const slow = o.throttled && o.lasts !== null && hour * 2 >= o.lasts
  ctx.emit({ hops: ['users', 'ec2'], color: COLORS.request, tag: `${s.demand}% CPU`, back: true, backColor: slow ? COLORS.miss : COLORS.hit, backTag: slow ? `${o.baseline}% only` : undefined })
  if (o.burstable) {
    ctx.emit({ hops: ['ec2', 'credits'], color: COLORS.sync, tag: `-${o.spend} +${o.earn}/h`, delay: 0.6 })
    if (hour % 3 === 0) ctx.log('credits', `${String(8 + hour * 2).padStart(2, '0')}:00  CPUCreditBalance ${balance}  (earn ${o.earn}/h, spend ${o.spend}/h)`, balance > 0 ? 'info' : 'warn')
    if (slow && hour % 3 === 1) ctx.log('ec2', `credits gone: CPU held at the ${o.baseline}% baseline while the app asks for ${s.demand}%`, 'err')
    if (s.unlimited && balance === 0 && o.extra) {
      ctx.emit({ hops: ['ec2', 'billing'], color: COLORS.miss, tag: 'surplus credits', delay: 1 })
      if (hour % 3 === 2) ctx.log('billing', `unlimited: ${o.extra} vCPU-hours a day above the ${o.baseline}% baseline, billed at the flat surplus rate`, 'warn')
    }
  } else if (hour % 3 === 0) ctx.log('ec2', `${s.type}: fixed performance, ${s.demand}% CPU delivered, no credits involved`, 'ok')
  return 1.4
}

export function ec2Stats(ctx: SimContext): Stat[] {
  const s = ec2Params(ctx.params)
  const o = ec2Outcome(s)
  return [
    { node: 'ec2', label: 'CPU at end of day', value: `${o.delivered}%`, num: o.delivered, tone: o.delivered < s.demand ? 'bad' : 'good' },
    { node: 'credits', label: 'Balance lasts', value: !o.burstable ? 'no credits' : o.lasts === null ? 'never runs out' : `${o.lasts} h`, num: o.lasts ?? undefined },
    { node: 'credits', label: 'Credits an hour', value: o.burstable ? `+${o.earn} / -${o.spend}` : 'none' },
    { node: 'billing', label: 'Extra vCPU-hours a day', value: String(o.extra), num: o.extra, tone: o.extra ? 'bad' : 'good' },
    { node: 'users', label: 'App asks for', value: `${s.demand}% CPU`, num: s.demand },
  ]
}

export function ec2Config(ctx: SimContext): ConfigFile[] {
  const s = ec2Params(ctx.params)
  const o = ec2Outcome(s)
  return [
    {
      node: 'ec2',
      path: `instance (${s.type})`,
      text: o.burstable
        ? [`vCPUs: ${o.vcpus}   baseline: ${o.baseline}% per vCPU`, `earns ${o.earn} credits/h, accrues at most ${o.max}`, `credit specification: ${s.unlimited ? 'unlimited' : 'standard'}`].join('\n')
        : `vCPUs: ${o.vcpus}   fixed performance (no CPU credits)`,
    },
    { node: 'credits', path: 'the arithmetic', text: o.burstable ? `spend = ${o.vcpus} vCPUs x ${s.demand}% x 60 min = ${o.spend} credits/h\nnet = ${o.earn} - ${o.spend} = ${o.net} credits/h` : 'no credits: every vCPU runs at full speed' },
  ]
}
