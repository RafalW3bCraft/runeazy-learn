import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Metering VM time: billing granularity, repeated usage events and the invoice grace period ──
//
// Amazon EC2 pricing (aws.amazon.com/ec2/pricing, read 2026-12-07): "Amazon EC2 usage is billed in one-second
// increments, with a minimum of 60 seconds", the same for provisioned EBS volumes. AWS What's New, October 2017
// (Announcing Amazon EC2 per second billing): EC2 moved Linux instances from per-hour to per-second billing with a
// 60 second minimum, so customers are no longer charged "for the minutes and seconds remaining in the hours".
// CloudEvents 1.0.2, the id attribute: producers make source + id unique for each distinct event; a duplicate
// re-sent "e.g. due to a network error" may have the same id, and consumers may assume identical source and id are
// duplicates. Stripe, Create a billing meter event: an optional identifier, unique "within a rolling period of at
// least 24 hours", meant for accidental retries; a timestamp within the past 35 calendar days or up to 5 minutes
// ahead. Stripe, Create and configure a meter: Raw ingestion adds every event, sum aggregates a billing period.
// Stripe, Configure an invoice finalisation grace period: every invoice has a default grace period of 1 hour, during
// which usage can still be reported for the previous period; it can be set up to 72 hours; usage reported after it
// may appear in meter summaries but is added neither to the finalised invoice nor to the next one.
//
// The story, all this example's numbers: one customer's month of VMs. 900 short CI VMs run 40 s each and 100 build
// VMs run 1.5 h each: 160 VM-hours used. Each VM sends one usage event with its run time when it stops. The
// collector resends 5% of the events because a reply timed out after the first copy had arrived: 45 short and 5
// long. At the month's end a collector restart holds back the events of 10 long VMs, which reach the meter 1.5 h
// after the period closed. Simplifications: one event per VM run, no VM crosses the period boundary, the duplicates
// and the late events are separate VMs, the meter keeps every id it has seen for the whole period, and an event
// that arrives exactly at the end of the grace period is not modelled (the slider moves in whole hours). Prices are
// left out: the readouts stay in VM-hours.

export type CbmeterGranularity = 'sec60' | 'sec' | 'hour'
export interface CbmeterSetup { granularity: CbmeterGranularity; dedup: boolean; grace: number }

/** This example's month: [VM runs, seconds each]. */
export const CBMETER_SHORT = { runs: 900, secs: 40 }
export const CBMETER_LONG = { runs: 100, secs: 5400 }
/** This example's: events sent twice by the collector (5% of each kind). */
export const CBMETER_DUP = { short: 45, long: 5 }
/** This example's: long-VM events held back by a collector restart, and how late they arrive. */
export const CBMETER_LATE = { long: 10, hours: 1.5 }
/** Stripe's default and maximum invoice finalisation grace period, in hours. */
export const CBMETER_GRACE_DEFAULT = 1
export const CBMETER_GRACE_MAX = 72

const granularityName: Record<CbmeterGranularity, string> = {
  sec60: 'per second, 60 s minimum',
  sec: 'per second, no minimum',
  hour: 'per started hour',
}

export function cbmeterParams(params: Params): CbmeterSetup {
  const g = String(p(params, 'granularity', 'sec60'))
  const d = p(params, 'dedup', true) as unknown
  return {
    granularity: (g === 'sec' || g === 'hour' ? g : 'sec60') as CbmeterGranularity,
    dedup: !(d === false || d === 'false' || d === 0 || d === '0'),
    grace: Number(p(params, 'grace', 3)),
  }
}

/** Seconds billed for one run of `secs` seconds. */
export function cbmeterBilled(granularity: CbmeterGranularity, secs: number) {
  if (granularity === 'hour') return Math.ceil(secs / 3600) * 3600
  if (granularity === 'sec60') return Math.max(60, secs)
  return secs
}

const hours = (s: number) => Math.round((s / 3600) * 100) / 100

export function cbmeterOutcome(s: CbmeterSetup) {
  const bs = cbmeterBilled(s.granularity, CBMETER_SHORT.secs)
  const bl = cbmeterBilled(s.granularity, CBMETER_LONG.secs)
  const usedSecs = CBMETER_SHORT.runs * CBMETER_SHORT.secs + CBMETER_LONG.runs * CBMETER_LONG.secs
  const roundedSecs = CBMETER_SHORT.runs * bs + CBMETER_LONG.runs * bl
  const dupSecs = CBMETER_DUP.short * bs + CBMETER_DUP.long * bl
  const lateIn = s.grace > CBMETER_LATE.hours
  const lateSecs = CBMETER_LATE.long * bl
  const invoicedSecs = roundedSecs + (s.dedup ? 0 : dupSecs) - (lateIn ? 0 : lateSecs)
  const used = hours(usedSecs)
  const invoiced = hours(invoicedSecs)
  return {
    ...s,
    billedShort: bs,
    billedLong: bl,
    used,
    runs: CBMETER_SHORT.runs + CBMETER_LONG.runs,
    rounding: hours(roundedSecs - usedSecs),
    sentTwice: CBMETER_DUP.short + CBMETER_DUP.long,
    dropped: s.dedup ? CBMETER_DUP.short + CBMETER_DUP.long : 0,
    counted: s.dedup ? 0 : hours(dupSecs),
    lateIn,
    lateLeftOut: lateIn ? 0 : CBMETER_LATE.long,
    lateHours: lateIn ? 0 : hours(lateSecs),
    invoiced,
    diff: Math.round((invoiced - used) * 100) / 100,
  }
}

type Step = (ctx: SimContext) => void

function cbmeterSteps(s: CbmeterSetup): Step[] {
  const o = cbmeterOutcome(s)
  const run: Step = (ctx) => {
    ctx.emit({ hops: ['hosts', 'collector'], color: COLORS.request, tag: 'vm-7f3 stopped: 40 s' })
    ctx.emit({ hops: ['collector', 'meter'], color: COLORS.request, tag: 'id evt-7f3, value 40', delay: 0.4, back: true, backColor: COLORS.hit, backTag: 'accepted' })
    ctx.log('hosts', `vm-7f3 ran 40 s; this month: ${o.runs} VM runs, ${o.used} VM-hours used`, 'info')
    ctx.log('meter', `${granularityName[s.granularity]}: a 40 s run is billed ${o.billedShort} s, a 1.5 h run ${o.billedLong} s`, s.granularity === 'hour' ? 'warn' : 'info')
  }
  const retry: Step = (ctx) => {
    ctx.emit({ hops: ['collector', 'meter'], color: COLORS.request, tag: 'id evt-9a1, value 40', dropAt: 0.9, dropTag: 'reply timed out' })
    if (s.dedup) {
      ctx.emit({ hops: ['collector', 'meter'], color: COLORS.sync, tag: 'id evt-9a1 again', delay: 0.6, back: true, backColor: COLORS.hit, backTag: 'seen: dropped' })
      ctx.log('meter', `evt-9a1 already counted: duplicate dropped (${o.dropped} this month)`, 'ok')
    } else {
      ctx.emit({ hops: ['collector', 'meter'], color: COLORS.sync, tag: 'id evt-9a1 again', delay: 0.6, back: true, backColor: COLORS.miss, backTag: 'counted twice' })
      ctx.log('meter', `no id check: ${o.sentTwice} resent events add ${o.counted} VM-hours`, 'warn')
    }
  }
  const close: Step = (ctx) => {
    ctx.emit({ hops: ['meter', 'invoice'], color: COLORS.request, tag: 'period closed: draft invoice' })
    ctx.log('invoice', `period ends 00:00; the draft stays open ${s.grace} h for late usage`, 'info')
    ctx.log('collector', `collector restarted: ${CBMETER_LATE.long} events of 1.5 h VMs held back`, 'warn')
  }
  const late: Step = (ctx) => {
    if (o.lateIn) {
      ctx.emit({ hops: ['collector', 'meter', 'invoice'], color: COLORS.request, tag: `${CBMETER_LATE.long} events, 1.5 h late`, back: true, backColor: COLORS.hit, backTag: 'on the draft' })
      ctx.log('invoice', `01:30  ${CBMETER_LATE.long} late events arrive inside the ${s.grace} h grace period: added`, 'ok')
    } else {
      ctx.emit({ hops: ['collector', 'meter', 'invoice'], color: COLORS.request, tag: `${CBMETER_LATE.long} events, 1.5 h late`, dropAt: 2, dropTag: 'invoice already final' })
      ctx.log('invoice', `01:30  ${CBMETER_LATE.long} events arrive after the ${s.grace} h grace period: left out, ${o.lateHours} VM-hours unbilled`, 'err')
    }
  }
  const bill: Step = (ctx) => {
    ctx.emit({ hops: ['invoice', 'customer'], color: o.diff === 0 ? COLORS.hit : o.diff > 0 ? COLORS.miss : COLORS.error, tag: `${o.invoiced} VM-hours` })
    ctx.log('invoice', `finalised ${s.grace} h after the period: ${o.invoiced} VM-hours for ${o.used} used`, o.diff > 10 || o.diff < 0 ? 'warn' : 'ok')
  }
  return [run, retry, close, late, bill, () => {}]
}

/** One step of the month per cycle: a run, a retry, the close, the late backlog, the invoice. */
export function cbmeterCycle(round: number, ctx: SimContext) {
  const steps = cbmeterSteps(cbmeterParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.8
}

export function cbmeterStats(ctx: SimContext): Stat[] {
  const s = cbmeterParams(ctx.params)
  const o = cbmeterOutcome(s)
  return [
    { node: 'invoice', label: 'VM-hours invoiced', value: String(o.invoiced), num: o.invoiced, tone: o.diff < 0 || o.diff > 10 ? 'bad' : 'good' },
    { node: 'hosts', label: 'VM-hours used', value: String(o.used), num: o.used },
    { node: 'meter', label: 'Added by rounding', value: `${o.rounding} h`, num: o.rounding, tone: o.rounding > 10 ? 'bad' : 'neutral' },
    { node: 'meter', label: 'Duplicates dropped', value: String(o.dropped), num: o.dropped, tone: s.dedup ? 'good' : 'bad' },
    { node: 'collector', label: 'Events sent twice', value: String(o.sentTwice), num: o.sentTwice },
    { node: 'invoice', label: 'Late events left out', value: String(o.lateLeftOut), num: o.lateLeftOut, tone: o.lateLeftOut ? 'bad' : 'good', failure: o.lateLeftOut ? 'Usage arrived after the invoice was final' : undefined },
    { node: 'invoice', label: 'Final after period end', value: `${s.grace} h`, num: s.grace },
    { node: 'customer', label: 'Billed minus used', value: `${o.diff} h`, num: o.diff, tone: o.diff < 0 || o.diff > 10 ? 'bad' : 'neutral' },
  ]
}

export function cbmeterConfig(ctx: SimContext): ConfigFile[] {
  const s = cbmeterParams(ctx.params)
  const o = cbmeterOutcome(s)
  return [{
    node: 'meter',
    path: 'meter',
    text: [
      'event_name: vm_seconds',
      'aggregation: sum over the billing period',
      `granularity: ${granularityName[s.granularity]}`,
      `duplicate ids: ${s.dedup ? 'dropped (first copy wins)' : 'not checked, every copy counts'}`,
    ].join('\n'),
  }, {
    node: 'invoice',
    path: 'this example',
    text: [
      `${CBMETER_SHORT.runs} VMs x 40 s + ${CBMETER_LONG.runs} VMs x 1.5 h = ${o.used} VM-hours used`,
      `rounding adds ${o.rounding} h; ${o.sentTwice} events sent twice, ${o.dropped} dropped`,
      `${CBMETER_LATE.long} events arrive 1.5 h after the close; grace ${s.grace} h: ${o.lateIn ? 'added' : 'left out'}`,
      `invoiced: ${o.invoiced} VM-hours`,
    ].join('\n'),
  }]
}
