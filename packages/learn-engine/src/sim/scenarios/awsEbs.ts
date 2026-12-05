import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── EBS General Purpose SSD volumes: gp2 I/O credits and the gp3 baseline ──
//
// Amazon EBS User Guide, General Purpose SSD volumes: a gp2 volume's baseline is 3 IOPS per GiB, at least 100 and at
// most 16,000. A gp2 volume with a baseline under 3,000 IOPS can burst to 3,000 IOPS by spending I/O credits at the
// rate of the IOPS above the baseline (burst duration = credit balance / (burst IOPS - baseline IOPS)); it earns
// 3 credits per GiB per second while demand is at or below the baseline, holds at most 5.4 million and starts with
// 5.4 million. When the bucket is empty, I/O is throttled to the baseline, and the CloudWatch metric BurstBalance
// (gp2, st1 and sc1 only) shows the percentage left. A gp3 volume does not burst: it sustains 3,000 IOPS and
// 125 MiB/s at any size, and more can be provisioned separately (up to 80,000 IOPS at 500 IOPS per GiB).
// Here a database runs a steady job at the IOPS you set on one volume that starts with a full bucket. The job, its
// length and its 16 KiB I/O size are this example's (small enough that no throughput limit applies); the model
// applies the baseline the moment the bucket empties, leaves gp3 at its included 3,000 IOPS, and ignores the
// instance's own EBS limits.

export type EbsType = 'gp2' | 'gp3'
export interface EbsSetup { type: EbsType; size: number; iops: number }

export const EBS_GP2_IOPS_PER_GIB = 3
export const EBS_GP2_MIN_IOPS = 100
export const EBS_GP2_MAX_IOPS = 16000
export const EBS_GP2_BURST_IOPS = 3000
export const EBS_CREDIT_BUCKET = 5_400_000
export const EBS_GP3_IOPS = 3000

export function ebsParams(params: Params): EbsSetup {
  return { type: p(params, 'type', 'gp2') as EbsType, size: Number(p(params, 'size', 100)), iops: Number(p(params, 'iops', 1500)) }
}

const one = (x: number) => Math.round(x * 10) / 10

export function ebsOutcome(s: EbsSetup) {
  const gp2 = s.type === 'gp2'
  const baseline = gp2 ? Math.min(EBS_GP2_MAX_IOPS, Math.max(EBS_GP2_MIN_IOPS, EBS_GP2_IOPS_PER_GIB * s.size)) : EBS_GP3_IOPS
  const bucket = gp2 && baseline < EBS_GP2_BURST_IOPS // only these volumes spend and earn credits
  const burst = bucket ? Math.min(s.iops, EBS_GP2_BURST_IOPS) : Math.min(s.iops, baseline) // IOPS while credits last
  const drain = Math.max(0, burst - baseline) // credits a second
  const seconds = drain ? EBS_CREDIT_BUCKET / drain : null
  const sustained = Math.min(s.iops, baseline) // IOPS once the bucket is empty
  return {
    gp2, baseline, bucket, burst, drain, seconds, sustained,
    lasts: seconds === null ? null : one(seconds / 60), // minutes from a full bucket; null: never runs out
    short: s.iops - sustained,
    refill: bucket ? one(EBS_CREDIT_BUCKET / baseline / 3600) : null, // hours for an idle volume to refill an empty bucket
    lowest: !gp2 ? null : drain ? 0 : 100, // BurstBalance, percent
  }
}

/** Six steps drain the bucket, four more run on the empty bucket; then the job starts again with a full one. */
export function ebsCycle(round: number, ctx: SimContext) {
  const s = ebsParams(ctx.params)
  const o = ebsOutcome(s)
  const step = round % 10
  const balance = o.lasts === null ? 100 : Math.max(0, Math.round(100 - (step * 100) / 6))
  const empty = o.lasts !== null && step >= 6
  const minute = o.lasts === null ? step * 15 : Math.round((step * o.lasts) / 6)
  ctx.emit({ hops: ['app', 'volume'], color: COLORS.request, tag: `${s.iops} IOPS`, back: true, backColor: empty ? COLORS.miss : COLORS.hit, backTag: empty ? `${o.sustained} IOPS only` : undefined })
  if (o.bucket) ctx.emit({ hops: ['volume', 'credits'], color: empty ? COLORS.miss : COLORS.sync, tag: empty ? 'bucket empty' : o.drain ? `-${o.drain}/s` : 'bucket full', delay: 0.6 })
  if (step % 2 === 0) ctx.emit({ hops: ['volume', 'cloudwatch'], color: COLORS.sync, tag: o.gp2 ? `BurstBalance ${balance}%` : `VolumeAvgIOPS ${o.sustained}`, delay: 0.9 })
  if (step % 3 === 0) {
    if (!o.gp2) ctx.log('volume', `gp3: ${o.baseline} IOPS at any size, no credits; ${s.iops} IOPS delivered`, 'ok')
    else if (!o.bucket) ctx.log('volume', `gp2 ${s.size} GiB: baseline ${o.baseline} IOPS, no burst needed; ${o.sustained} IOPS delivered`, 'ok')
    else ctx.log('credits', `t+${minute} min  BurstBalance ${balance}%  (${empty ? `empty: I/O held at the ${o.baseline} IOPS baseline` : o.drain ? `spending ${o.drain} credits/s above the ${o.baseline} IOPS baseline` : `demand within the ${o.baseline} IOPS baseline`})`, balance > 0 ? 'info' : 'warn')
  }
  if (empty && step % 3 === 1) ctx.log('volume', `bucket empty: I/O throttled to the ${o.baseline} IOPS baseline while the job asks for ${s.iops}`, 'err')
  return 1.4
}

export function ebsStats(ctx: SimContext): Stat[] {
  const s = ebsParams(ctx.params)
  const o = ebsOutcome(s)
  return [
    { node: 'credits', label: 'Burst lasts', value: !o.gp2 ? 'no credits' : o.lasts === null ? 'not needed' : `${o.lasts} min`, num: o.lasts ?? undefined, tone: o.lasts === null ? 'good' : 'bad' },
    { node: 'credits', label: 'Refill when idle', value: !o.gp2 ? 'no credits' : o.refill === null ? 'not needed' : `${o.refill} h`, num: o.refill ?? undefined },
    { node: 'volume', label: 'Sustained IOPS', value: String(o.sustained), num: o.sustained, tone: o.short ? 'bad' : 'good' },
    { node: 'volume', label: 'Baseline IOPS', value: String(o.baseline), num: o.baseline },
    { node: 'app', label: 'IOPS short', value: String(o.short), num: o.short, tone: o.short ? 'bad' : 'good' },
    { node: 'app', label: 'Workload', value: `${s.iops} IOPS`, num: s.iops },
    { node: 'cloudwatch', label: 'Lowest BurstBalance', value: o.lowest === null ? 'not reported' : `${o.lowest}%`, num: o.lowest ?? undefined, tone: o.lowest === 0 ? 'bad' : 'good' },
  ]
}

export function ebsConfig(ctx: SimContext): ConfigFile[] {
  const s = ebsParams(ctx.params)
  const o = ebsOutcome(s)
  return [
    {
      node: 'volume',
      path: `volume (${s.type})`,
      text: o.gp2
        ? [`VolumeType: gp2   Size: ${s.size} GiB`, `Iops: ${o.baseline}  (3 IOPS per GiB, 100 to 16,000)`, o.bucket ? 'bursts to 3,000 IOPS while I/O credits last' : 'baseline is at the burst level: no credits used'].join('\n')
        : [`VolumeType: gp3   Size: ${s.size} GiB`, `Iops: ${o.baseline}   Throughput: 125 MiB/s`, 'included at any size; no burst, no credits'].join('\n'),
    },
    {
      node: 'credits',
      path: 'the arithmetic',
      text: !o.gp2
        ? 'gp3 has no I/O credits:\n3,000 IOPS sustained at any size'
        : !o.bucket
          ? `baseline ${o.baseline} IOPS is at or above the 3,000 IOPS burst level:\nno credits are spent`
          : o.seconds === null
            ? `bucket: 5,400,000 I/O credits, full\n${s.iops} IOPS is within the ${o.baseline} baseline: nothing spent`
            : `bucket: 5,400,000 I/O credits\nspend = ${o.burst} - ${o.baseline} = ${o.drain} credits/s\n5,400,000 / ${o.drain} = ${Math.round(o.seconds)} s = ${o.lasts} min`,
    },
  ]
}
