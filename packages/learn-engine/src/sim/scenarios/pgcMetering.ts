import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Metering a serverless PostgreSQL: Neon's compute and storage meters ──
//
// Neon docs as read on 2026-12-05 (Plans; Scale to zero; Configuring scale to zero; Autoscaling; Understanding Neon's
// autoscaling algorithm; History window; Consumption metrics; Usage and cost calculations):
// - Compute is metered in CU-hours: compute size in Compute Units (1 CU is about 4 GB of RAM with its CPU and local
//   SSD) times hours running; with autoscaling, average size times hours running. The consumption API reports it as
//   compute_unit_seconds. Every compute counts, read replicas included.
// - Autoscaling keeps the size between a minimum and a maximum (the range may not exceed 8 CU) and resizes without a
//   restart. The autoscaler-agent aims to keep CPU load at or below 90%, memory at or below 75% and the working set
//   in the compute cache.
// - Scale to zero suspends a compute after 5 minutes of inactivity (suspend_timeout_seconds, default 300; -1 never
//   suspends). Suspended computes accrue no CU-hours. A query wakes it within a few hundred milliseconds. Each
//   connection resets the timer, so a frequent health check or cron job keeps the compute active 24/7.
// - Storage: root branches are billed on logical data size in GB-months, metered hourly; instant restore (history) is
//   the WAL kept inside the history window (default 1 day on paid plans, Launch up to 7 days), billed separately and
//   only for root branches. The v2 consumption metrics divide byte-hours by 744 to give byte-months.
// - Launch plan rates read 2026-12-05: 0.106 USD a CU-hour, 0.35 USD a GB-month of storage, 0.20 USD a GB-month of
//   history. Rates change; the meters are the point.
//
// This example's workload, not Neon's figures: a 31-day month (744 hours, so a GB held all month is one GB-month);
// the shop is busy 8 hours a day and its load then needs 2 CU; outside those hours nothing queries it; a 20 GB root
// branch that writes 4 GB of WAL a day; autoscaling maximum 4 CU.
// Simplified: the compute is at the size the load needs at once, and drops to the minimum as soon as the load stops
// (the real autoscaler polls every few seconds); the 5-minute idle tail runs at the minimum size; data size and WAL
// rate are constant all month; one root branch, no child branches, read replicas, snapshots or network transfer;
// the Free plan's allowances are not modelled.

export type MeterStz = 'on' | 'pinged' | 'off'
export interface MeterSetup { min: number; stz: MeterStz; days: number }

export const METER_DAYS = 31
export const METER_HOURS = METER_DAYS * 24
export const METER_BUSY_H = 8
export const METER_NEED_CU = 2
export const METER_MAX_CU = 4
export const METER_TAIL_H = 5 / 60
export const METER_DATA_GB = 20
export const METER_WAL_GB_DAY = 4
export const RATE_CU = 0.106
export const RATE_GB = 0.35
export const RATE_HISTORY = 0.2

export function pgmeterParams(params: Params): MeterSetup {
  return {
    min: Number(p(params, 'min', '0.25')),
    stz: p(params, 'stz', 'on') as MeterStz,
    days: Number(p(params, 'days', 1)),
  }
}

const cents = (n: number) => Math.round(n * 100) / 100
const r2 = (n: number) => Math.round(n * 100) / 100
const fmt = (n: number) => r2(n).toString()
const usd = (n: number) => `${n.toFixed(2)} USD`

export function pgmeterOutcome(s: MeterSetup) {
  const min = Math.min(s.min, METER_MAX_CU)
  const busySize = Math.min(METER_MAX_CU, Math.max(METER_NEED_CU, min))
  const suspends = s.stz === 'on'
  const busyHours = METER_BUSY_H * METER_DAYS
  const runningExact = suspends ? (METER_BUSY_H + METER_TAIL_H) * METER_DAYS : METER_HOURS
  const idleHours = runningExact - busyHours
  const cuExact = busyHours * busySize + idleHours * min
  const cuHours = r2(cuExact)
  const running = r2(runningExact)
  const wakeups = suspends ? METER_DAYS : 0
  const checksPerDay = s.stz === 'pinged' ? 24 * 60 : 0
  const storageGbMonth = METER_DATA_GB
  const historyGbMonth = METER_WAL_GB_DAY * s.days
  const computeUsd = cents(cuExact * RATE_CU)
  const storageUsd = cents(storageGbMonth * RATE_GB)
  const historyUsd = cents(historyGbMonth * RATE_HISTORY)
  const billUsd = cents(computeUsd + storageUsd + historyUsd)
  return {
    min, busySize, busyHours, cuSeconds: Math.round(cuExact * 3600), idleHours: r2(idleHours), running, cuHours, wakeups, checksPerDay,
    storageGbMonth, historyGbMonth, computeUsd, storageUsd, historyUsd, billUsd, suspends,
    reach: s.days === 0 ? 'none' : `${s.days} ${s.days === 1 ? 'day' : 'days'}`,
  }
}

type Step = (ctx: SimContext) => void

function pgmeterSteps(s: MeterSetup): Step[] {
  const o = pgmeterOutcome(s)
  const busy: Step = (ctx) => {
    for (let i = 0; i < 3; i++) ctx.emit({ hops: ['app', 'compute'], color: COLORS.request, tag: i === 0 ? 'SELECT, INSERT' : undefined, back: true, backColor: COLORS.hit, delay: i * 0.3 })
    ctx.emit({ hops: ['compute', 'storage'], color: COLORS.sync, tag: 'WAL', delay: 0.5 })
    ctx.log('compute', `09:00 load arrives: autoscaler-agent scales ${o.min} CU -> ${o.busySize} CU, no restart`, 'info')
    ctx.log('app', `busy 09:00-17:00: ${METER_BUSY_H} h a day at ${o.busySize} CU`, 'info')
  }
  const meterBusy: Step = (ctx) => {
    ctx.emit({ hops: ['compute', 'meter'], color: COLORS.sync, tag: `${o.busySize * 3600} CU-s an hour` })
    ctx.log('meter', `compute_unit_seconds += ${o.busySize} CU x 3600 s for each busy hour`, 'info')
  }
  const quiet: Step = (ctx) => {
    if (s.stz === 'pinged') {
      for (let i = 0; i < 3; i++) ctx.emit({ hops: ['uptime', 'compute'], color: COLORS.request, tag: i === 0 ? 'SELECT 1' : undefined, back: true, backColor: COLORS.hit, delay: i * 0.5 })
      ctx.log('uptime', 'SELECT 1 every 60 s: each connection resets the 300 s idle timer', 'warn')
      ctx.log('compute', `17:00 load stops: size drops to ${o.min} CU, but the compute never goes idle for 5 minutes`, 'warn')
    } else {
      ctx.log('compute', `17:00 load stops: size drops to the minimum, ${o.min} CU`, 'info')
    }
  }
  const idle: Step = (ctx) => {
    if (o.suspends) {
      ctx.emit({ hops: ['compute', 'meter'], color: COLORS.hit, tag: 'suspended: 0 CU-s' })
      ctx.log('compute', '17:05 no activity for 300 s: compute suspended (status Idle)', 'ok')
      ctx.log('meter', 'a suspended compute accrues no CU-hours', 'ok')
    } else {
      ctx.emit({ hops: ['compute', 'meter'], color: COLORS.miss, tag: `${o.min * 3600} CU-s an hour` })
      ctx.log('compute', `17:00-09:00 still Active at ${o.min} CU: ${METER_HOURS - o.busyHours} idle hours a month`, 'warn')
      ctx.log('meter', `idle hours are metered too: ${fmt(o.idleHours * o.min)} CU-hours of ${fmt(o.cuHours)}`, 'warn')
    }
  }
  const wake: Step = (ctx) => {
    if (o.suspends) {
      ctx.emit({ hops: ['app', 'compute'], color: COLORS.miss, tag: 'first query: wake', back: true, backColor: COLORS.hit })
      ctx.log('app', 'next morning: the first connection wakes the compute in a few hundred ms', 'info')
      ctx.log('compute', 'session context reset: prepared statements, temp tables, in-memory statistics', 'info')
    } else {
      ctx.emit({ hops: ['app', 'compute'], color: COLORS.request, tag: 'first query', back: true, backColor: COLORS.hit })
      ctx.log('app', 'next morning: the compute is already active, no wake-up', 'info')
    }
  }
  const storage: Step = (ctx) => {
    ctx.emit({ hops: ['storage', 'meter'], color: COLORS.sync, tag: `${o.storageGbMonth} GB + ${o.historyGbMonth} GB history` })
    ctx.log('storage', `root branch ${METER_DATA_GB} GB logical size; WAL kept for ${o.reach}: about ${o.historyGbMonth} GB`, 'info')
    ctx.log('meter', `root_branch_bytes_month -> ${o.storageGbMonth} GB-month, instant_restore_bytes_month -> ${o.historyGbMonth} GB-month`, 'info')
  }
  const bill: Step = (ctx) => {
    ctx.log('meter', `${fmt(o.cuHours)} CU-h x 0.106 = ${usd(o.computeUsd)}; storage ${usd(o.storageUsd)}; history ${usd(o.historyUsd)}`, 'info')
    ctx.log('meter', `month: ${usd(o.billUsd)} (Launch rates read 2026-12-05)`, o.suspends ? 'ok' : 'warn')
  }
  return [busy, meterBusy, quiet, idle, wake, storage, bill, () => {}]
}

/** One moment of the shop's day, and of the month's meters, per cycle. */
export function pgmeterCycle(round: number, ctx: SimContext) {
  const steps = pgmeterSteps(pgmeterParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgmeterStats(ctx: SimContext): Stat[] {
  const s = pgmeterParams(ctx.params)
  const o = pgmeterOutcome(s)
  return [
    { node: 'app', label: 'Wake-ups a month', value: String(o.wakeups), num: o.wakeups },
    { node: 'uptime', label: 'Health checks a day', value: String(o.checksPerDay), num: o.checksPerDay, tone: o.checksPerDay ? 'bad' : 'neutral' },
    { node: 'compute', label: 'Compute CU-hours', value: fmt(o.cuHours), num: o.cuHours, tone: o.suspends ? 'good' : 'bad' },
    { node: 'compute', label: 'Hours running', value: `${fmt(o.running)} h`, num: o.running },
    { node: 'compute', label: 'Size while idle', value: o.suspends ? '0 CU' : `${o.min} CU`, num: o.suspends ? 0 : o.min },
    { node: 'storage', label: 'Root branch storage', value: `${o.storageGbMonth} GB-month`, num: o.storageGbMonth },
    { node: 'storage', label: 'History storage', value: `${o.historyGbMonth} GB-month`, num: o.historyGbMonth, tone: o.historyGbMonth > o.storageGbMonth ? 'bad' : 'neutral' },
    { node: 'storage', label: 'Restore reaches back', value: o.reach },
    { node: 'meter', label: 'Compute charge', value: usd(o.computeUsd), num: o.computeUsd },
    { node: 'meter', label: 'Bill for the month', value: usd(o.billUsd), num: o.billUsd },
  ]
}

export function pgmeterConfig(ctx: SimContext): ConfigFile[] {
  const s = pgmeterParams(ctx.params)
  const o = pgmeterOutcome(s)
  const timeout = s.stz === 'off' ? -1 : 300
  return [
    {
      node: 'compute',
      path: 'PATCH /projects/{project_id}/endpoints/{endpoint_id}',
      text: [
        '{ "endpoint": {',
        `    "autoscaling_limit_min_cu": ${o.min},`,
        `    "autoscaling_limit_max_cu": ${METER_MAX_CU},`,
        `    "suspend_timeout_seconds": ${timeout}${timeout === -1 ? '   // never suspends' : '   // 5 minutes'}`,
        '} }',
      ].join('\n'),
    },
    {
      node: 'uptime',
      path: 'uptime check',
      text: s.stz === 'pinged' ? 'every 60 s: psql "$DATABASE_URL" -c "SELECT 1"\n# each connection resets the scale-to-zero timer' : '# no health check against the database',
    },
    {
      node: 'storage',
      path: 'project settings: history window',
      text: `history window = ${o.reach}\n# WAL older than the window is removed and stops being billed`,
    },
    {
      node: 'meter',
      path: `consumption, ${METER_DAYS}-day month`,
      text: [
        `compute_unit_seconds         ${o.cuSeconds}   (${fmt(o.cuHours)} CU-hours)`,
        `root_branch_bytes_month      ${o.storageGbMonth * 1e9}   (${o.storageGbMonth} GB-months)`,
        `instant_restore_bytes_month  ${o.historyGbMonth * 1e9}   (${o.historyGbMonth} GB-months)`,
      ].join('\n'),
    },
  ]
}
