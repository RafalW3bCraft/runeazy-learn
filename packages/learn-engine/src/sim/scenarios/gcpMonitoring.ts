import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Where a log entry goes: the Log Router, sinks, buckets and what alerts can see ──
//
// Cloud Logging documentation (Route log entries; Store log entries; Quotas and limits; Log-based metrics overview;
// Monitor your logs) and the Google Cloud Observability pricing page, read 2026-12-05. Every project has a Log
// Router; each sink in the project evaluates each entry independently, so several sinks can route the same entry.
// A sink routes an entry that matches its inclusion filter and none of its exclusion filters (up to 50 a sink).
// The _Required sink sends Admin Activity, System Event and Access Transparency audit logs to the _Required
// bucket, kept 400 days, not configurable and not charged. The _Default sink sends the rest to the _Default
// bucket, kept 30 days unless you set 1 to 3650 days. Storage costs $0.50 per GiB streamed into log buckets after
// the first 50 GiB per project per month; logs retained more than 30 days cost $0.01 per GiB per month; routing is
// free. User-defined log-based metrics count included and excluded entries, so a metric-based alerting policy on
// one still fires; log-based alerting policies (and system-defined metrics) only see entries a sink routes to a
// log bucket. Log entries routed to Cloud Storage are written in hourly batches and are not searchable in Logs
// Explorer.
//
// This example's numbers: one project whose checkout service on GKE writes 15 GiB of DEBUG, 4 GiB of INFO and
// WARNING and 1 GiB of ERROR entries a day. Simplifications: steady state, a 30-day month, the free allotment
// used by this project's _Default bucket alone, list prices in US dollars, no Cloud Storage or metric charges, no
// vended network logs, the slider stops at 400 days, the 7-day grace period after shortening retention is left
// out, and "fires" assumes a burst of errors that crosses the alerting policy's threshold.

export interface GmonSetup { exclude: string; retention: number; archive: boolean }

export const GMON_DEBUG = 15
export const GMON_INFO = 4
export const GMON_ERROR = 1
export const GMON_WRITTEN = GMON_DEBUG + GMON_INFO + GMON_ERROR
export const GMON_FREE_GIB = 50
export const GMON_STORAGE_CENTS = 50
export const GMON_RETENTION_CENTS = 1
export const GMON_DEFAULT_DAYS = 30
export const GMON_REQUIRED_DAYS = 400
export const GMON_MONTH_DAYS = 30

export const GMON_FILTERS: Record<string, string> = {
  none: '(none)',
  debug: 'severity=DEBUG',
  app: 'resource.type="k8s_container"',
}

export function gmonParams(params: Params): GmonSetup {
  return {
    exclude: String(p(params, 'exclude', 'none')),
    retention: Number(p(params, 'retention', GMON_DEFAULT_DAYS)),
    archive: Boolean(p(params, 'archive', false)),
  }
}

export function gmonOutcome(s: GmonSetup) {
  const excluded = s.exclude === 'app' ? GMON_WRITTEN : s.exclude === 'debug' ? GMON_DEBUG : 0
  const stored = GMON_WRITTEN - excluded
  const errorsStored = s.exclude !== 'app'
  const monthly = stored * GMON_MONTH_DAYS
  const billable = Math.max(0, monthly - GMON_FREE_GIB)
  const retained = stored * Math.max(0, s.retention - GMON_DEFAULT_DAYS)
  const storageCents = billable * GMON_STORAGE_CENTS
  const retentionCents = retained * GMON_RETENTION_CENTS
  return {
    excluded, stored, monthly, billable, retained,
    storageCharge: storageCents / 100,
    retentionCharge: retentionCents / 100,
    charge: (storageCents + retentionCents) / 100,
    errorDays: errorsStored ? s.retention : 0,
    debugDays: s.exclude === 'none' ? s.retention : 0,
    archived: s.archive ? GMON_WRITTEN : 0,
    metricAlert: true,
    logAlert: errorsStored,
    alerts: errorsStored ? 2 : 1,
  }
}

const usd = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2))

/** Each cycle: a day's entries pass the sinks, an audit entry goes to _Required, then a burst of errors. */
export function gmonCycle(round: number, ctx: SimContext) {
  const s = gmonParams(ctx.params)
  const o = gmonOutcome(s)
  const turn = round % 4
  if (turn === 3) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['sources', 'router'], color: COLORS.request, tag: `${GMON_WRITTEN} GiB a day` })
    if (o.stored) ctx.emit({ hops: ['router', 'buckets'], color: COLORS.request, tag: `${o.stored} GiB to _Default`, back: true, backColor: COLORS.hit, delay: 0.4 })
    if (s.archive) ctx.emit({ hops: ['router', 'storage'], color: COLORS.sync, tag: `${o.archived} GiB archived`, delay: 0.6 })
    ctx.log('router', `_Default sink: ${o.stored} GiB routed, ${o.excluded} GiB excluded${s.exclude === 'none' ? '' : ` by ${GMON_FILTERS[s.exclude]}`}${s.archive ? `; archive sink: ${o.archived} GiB to Cloud Storage` : ''}`, o.stored ? 'info' : 'warn')
  } else if (turn === 1) {
    ctx.emit({ hops: ['sources', 'router'], color: COLORS.sync, tag: 'Admin Activity audit log' })
    ctx.emit({ hops: ['router', 'buckets'], color: COLORS.sync, tag: '_Required, 400 days', delay: 0.4 })
    ctx.log('buckets', `_Required: audit entry stored for ${GMON_REQUIRED_DAYS} days; _Default: ${o.stored} GiB a day kept ${s.retention} days`, 'info')
  } else {
    ctx.emit({ hops: ['sources', 'router'], color: COLORS.miss, tag: 'burst of ERROR entries' })
    ctx.emit({ hops: ['router', 'monitoring'], color: COLORS.sync, tag: 'checkout_errors counted', delay: 0.4 })
    if (o.logAlert) {
      ctx.emit({ hops: ['router', 'buckets'], color: COLORS.miss, tag: 'ERROR stored', delay: 0.4 })
      ctx.emit({ hops: ['buckets', 'monitoring'], color: COLORS.sync, tag: 'log-based alert', delay: 0.9 })
      ctx.log('monitoring', 'metric-based policy on checkout_errors fires; log-based alerting policy matches the stored entry and fires', 'ok')
    } else {
      ctx.log('monitoring', 'metric-based policy on checkout_errors fires; log-based alerting policy is silent: no sink routed the entry to a log bucket', 'err')
    }
  }
  return 1.3
}

export function gmonStats(ctx: SimContext): Stat[] {
  const s = gmonParams(ctx.params)
  const o = gmonOutcome(s)
  return [
    { node: 'buckets', label: 'Logging charge', value: `${usd(o.charge)} USD/month`, num: o.charge },
    { node: 'buckets', label: 'Stored per day', value: `${o.stored} GiB`, num: o.stored },
    { node: 'buckets', label: 'Errors searchable', value: `${o.errorDays} days`, num: o.errorDays, tone: o.errorDays ? 'good' : 'bad' },
    { node: 'buckets', label: 'Audit logs kept', value: `${GMON_REQUIRED_DAYS} days`, num: GMON_REQUIRED_DAYS },
    { node: 'router', label: 'Excluded per day', value: `${o.excluded} GiB`, num: o.excluded },
    { node: 'storage', label: 'Archived per day', value: `${o.archived} GiB`, num: o.archived },
    { node: 'monitoring', label: 'Metric alert', value: 'fires', num: 1, tone: 'good' },
    { node: 'monitoring', label: 'Log-based alert', value: o.logAlert ? 'fires' : 'silent', num: o.logAlert ? 1 : 0, tone: o.logAlert ? 'good' : 'bad' },
    { node: 'sources', label: 'Logs written', value: `${GMON_WRITTEN} GiB/day`, num: GMON_WRITTEN },
  ]
}

export function gmonConfig(ctx: SimContext): ConfigFile[] {
  const s = gmonParams(ctx.params)
  const o = gmonOutcome(s)
  const sinks = [
    '_Required -> _Required bucket (cannot be changed)',
    '_Default  -> _Default bucket',
    `  exclusion filter: ${GMON_FILTERS[s.exclude] ?? GMON_FILTERS.none}`,
    s.archive ? 'archive   -> storage.googleapis.com/example-logs-archive\n  inclusion filter: resource.type="k8s_container"' : '(no other sinks)',
  ]
  return [
    { node: 'router', path: 'log sinks in this project', text: sinks.join('\n') },
    { node: 'buckets', path: 'this example', text: `_Default: ${o.stored} GiB a day, kept ${s.retention} days\nstorage: (${o.stored} x ${GMON_MONTH_DAYS} - ${GMON_FREE_GIB} free) x $0.50 = $${usd(o.storageCharge)}\nretention: ${o.stored} x ${Math.max(0, s.retention - GMON_DEFAULT_DAYS)} days past 30 x $0.01 = $${usd(o.retentionCharge)}\n_Required: ${GMON_REQUIRED_DAYS} days, no charge` },
    { node: 'monitoring', path: 'alerting policies', text: `metric-based, on user-defined metric checkout_errors\n  counts included and excluded entries: fires\nlog-based, on a message in ERROR entries\n  needs the entry in a log bucket: ${o.logAlert ? 'fires' : 'silent'}` },
  ]
}
