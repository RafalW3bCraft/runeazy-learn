import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── When an Azure Monitor alert fires, how often it notifies, and when it resolves ──
//
// Microsoft Learn, read 2026-12-05. "Log data ingestion time in Azure Monitor": Azure platform metrics are available
// in under a minute in the metrics database; resource logs are usually available within 3 to 10 minutes end to end.
// "Troubleshoot log search alerts": logs are inherently more latent than metrics; with more than a 4-minute delay in
// fired alerts, consider metric alerts; the service retries the evaluation and the alert fires after the data
// arrives. "Create a metric alert rule" and "Create a log search alert rule": Check every (frequency) is how often
// the rule runs, Lookback period (window size) how far back it looks each time; a log search rule runs anywhere
// from every minute to once a day. "What are Azure Monitor alerts?": stateful alerts (Automatically resolve) fire
// once and send a resolved notification when the condition clears; a stateful metric alert resolves when the
// condition isn't met for three consecutive checks; a stateful log search alert resolves when it isn't met for
// 10 minutes at a 1-minute frequency and for three frequency periods at 5 to 15 minutes. Stateless alerts fire each
// time the condition is met; for stateless metric alerts, while the condition stays met a notification goes out
// sometime between one and six minutes apart when the frequency is under 5 minutes, and between the frequency and
// double it otherwise. The metric alert template sample allows evaluationFrequency PT1M, PT5M, PT10M, PT15M,
// PT30M and PT1H and windowSize PT15M among others.
//
// This example: a web app on App Service returns HTTP 5xx errors for 30 minutes, then is fixed. One alert rule
// watches it, either as a metric alert on the Http5xx platform metric (Total) or as a log search alert counting
// AppServiceHTTPLogs rows with ScStatus >= 500 in a Log Analytics workspace, with a 15-minute lookback and a
// threshold the outage crosses in its first minute. Simplifications: the metric delay is rounded up to 1 minute and
// the log delay is this example's 5 minutes (the documented range is 3 to 10); delays are treated as fixed, so
// a check sees the data L minutes after it happens; the worst case is modelled, where the first data lands just
// after a check (checks run at L + k x frequency); "isn't met for three checks" is counted from the last check
// that met the condition; stateless metric notifications are given as the documented range, reported as its upper
// end; action group rate limits and mute actions are not modelled; frequencies stop at 10 minutes because the
// documented log resolve rule overlaps at exactly 15.

export interface AzmonSetup { signal: string; freq: number; resolve: boolean }

export const AZMON_INCIDENT = 30
export const AZMON_LOOKBACK = 15
export const AZMON_METRIC_DELAY = 1
export const AZMON_LOG_DELAY = 5

export function azmonParams(params: Params): AzmonSetup {
  return {
    signal: String(p(params, 'signal', 'metric')),
    freq: Number(p(params, 'freq', '1')),
    resolve: Boolean(p(params, 'resolve', true)),
  }
}

export function azmonOutcome(s: AzmonSetup) {
  const logs = s.signal === 'logs'
  const delay = logs ? AZMON_LOG_DELAY : AZMON_METRIC_DELAY
  const f = s.freq
  // Checks run at delay + k*f (k >= 1); each sees record time up to k*f, over the lookback.
  const detect = delay + f
  const span = AZMON_INCIDENT + AZMON_LOOKBACK
  const metChecks = Math.ceil(span / f) - 1
  const lastMet = delay + metChecks * f
  const quiet = logs ? (f === 1 ? 10 : 3 * f) : 3 * f
  const resolvedAt = lastMet + quiet
  const firedSpan = lastMet - detect
  const minGap = f < 5 ? 1 : f
  const maxGap = f < 5 ? 6 : 2 * f
  let most = 2
  let fewest = 2
  if (!s.resolve) {
    if (logs) { most = metChecks; fewest = metChecks }
    else { most = 1 + Math.floor(firedSpan / minGap); fewest = 1 + Math.floor(firedSpan / maxGap) }
  }
  return {
    logs, delay, detect, metChecks, lastMet, quiet,
    resolvedAt: s.resolve ? resolvedAt : 0,
    resolveAfterFix: s.resolve ? resolvedAt - AZMON_INCIDENT : 0,
    firedFor: s.resolve ? resolvedAt - detect : lastMet - detect,
    notices: most, fewest,
    exact: s.resolve || logs,
    checksPerHour: 60 / f,
  }
}

const noticeText = (o: ReturnType<typeof azmonOutcome>) => (o.exact ? String(o.notices) : `up to ${o.notices}`)

/** Each cycle: the outage starts, the data reaches the rule, the alert fires, the fix lands, then a pause. */
export function azmonCycle(round: number, ctx: SimContext) {
  const s = azmonParams(ctx.params)
  const o = azmonOutcome(s)
  const store = o.logs ? 'logs' : 'metrics'
  const turn = round % 5
  if (turn === 4) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['app', 'metrics'], color: o.logs ? COLORS.sync : COLORS.miss, tag: 'Http5xx' })
    ctx.emit({ hops: ['app', 'logs'], color: o.logs ? COLORS.miss : COLORS.sync, tag: 'ScStatus 500 rows', delay: 0.3 })
    ctx.log('app', `minute 0: the web app starts returning HTTP 5xx; it is fixed at minute ${AZMON_INCIDENT}`, 'err')
  } else if (turn === 1) {
    ctx.emit({ hops: [store, 'rule'], color: COLORS.miss, tag: `${o.delay} min late` })
    ctx.log(store, o.logs ? `resource logs reach Log Analytics after ${o.delay} min in this example (3 to 10 documented)` : `the platform metric is ready in under a minute (${o.delay} min here)`, o.logs ? 'warn' : 'info')
    ctx.log('rule', `checks every ${s.freq} min, looks back ${AZMON_LOOKBACK} min: worst case ${o.delay} + ${s.freq} = ${o.detect} min to the first alert`, 'info')
  } else if (turn === 2) {
    ctx.emit({ hops: ['rule', 'actions'], color: COLORS.error, tag: `Fired at ${o.detect} min` })
    if (!s.resolve) {
      ctx.emit({ hops: ['rule', 'actions'], color: COLORS.error, tag: 'Fired again', delay: 0.5 })
      ctx.emit({ hops: ['rule', 'actions'], color: COLORS.error, tag: `${noticeText(o)} in all`, delay: 1 })
    }
    ctx.log('actions', s.resolve ? 'stateful: one Fired notification, then silence until it resolves' : o.logs ? `stateless: every check that meets the condition fires: ${o.notices} notifications` : `stateless metric alert: a notification every ${s.freq < 5 ? 1 : s.freq} to ${s.freq < 5 ? 6 : 2 * s.freq} min while met: ${o.fewest} to ${o.notices}`, s.resolve ? 'ok' : 'err')
  } else {
    ctx.emit({ hops: ['app', store], color: COLORS.hit, tag: 'fixed: no 5xx' })
    if (s.resolve) ctx.emit({ hops: ['rule', 'actions'], color: COLORS.hit, tag: `Resolved, ${o.resolveAfterFix} min later`, delay: 0.6 })
    ctx.log('rule', `the ${AZMON_LOOKBACK}-minute lookback still holds errors until minute ${AZMON_INCIDENT + AZMON_LOOKBACK}; last check that fires at ${o.lastMet} min`, 'info')
    ctx.log('rule', s.resolve
      ? `stateful: resolved after ${o.quiet} quiet minutes, at minute ${o.resolvedAt}, ${o.resolveAfterFix} min after the fix`
      : 'stateless: no resolved notification; the notifications just stop', s.resolve ? 'ok' : 'warn')
  }
  return 1.3
}

export function azmonStats(ctx: SimContext): Stat[] {
  const s = azmonParams(ctx.params)
  const o = azmonOutcome(s)
  return [
    { node: 'rule', label: 'First alert after', value: `${o.detect} min`, num: o.detect, tone: o.detect > 5 ? 'bad' : 'good' },
    { node: 'rule', label: 'Resolved after fix', value: s.resolve ? `${o.resolveAfterFix} min` : 'never (stateless)', num: s.resolve ? o.resolveAfterFix : undefined, tone: s.resolve ? 'neutral' : 'bad' },
    { node: 'rule', label: 'Checks per hour', value: String(o.checksPerHour), num: o.checksPerHour },
    { node: 'actions', label: 'Notifications sent', value: noticeText(o), num: o.notices, tone: o.notices > 2 ? 'bad' : 'good' },
    { node: 'actions', label: 'Resolved notification', value: s.resolve ? 'yes' : 'no', tone: s.resolve ? 'good' : 'bad' },
    { node: 'metrics', label: 'Metric data delay', value: `${AZMON_METRIC_DELAY} min`, num: AZMON_METRIC_DELAY },
    { node: 'logs', label: 'Log ingestion delay', value: `${AZMON_LOG_DELAY} min`, num: AZMON_LOG_DELAY },
    { node: 'app', label: '5xx errors for', value: `${AZMON_INCIDENT} min`, num: AZMON_INCIDENT },
  ]
}

export function azmonConfig(ctx: SimContext): ConfigFile[] {
  const s = azmonParams(ctx.params)
  const o = azmonOutcome(s)
  const rule = o.logs
    ? `az monitor scheduled-query create -n web-5xx \\\n  --condition "count 'q' > 10" \\\n  --condition-query q="AppServiceHTTPLogs | where ScStatus >= 500" \\\n  --evaluation-frequency ${s.freq}m --window-size ${AZMON_LOOKBACK}m \\\n  --auto-mitigate ${s.resolve}`
    : `az monitor metrics alert create -n web-5xx \\\n  --condition "total Http5xx > 10" \\\n  --evaluation-frequency ${s.freq}m --window-size ${AZMON_LOOKBACK}m \\\n  --auto-mitigate ${s.resolve}`
  return [
    { node: 'rule', path: o.logs ? 'log search alert rule' : 'metric alert rule', text: rule },
    { node: 'actions', path: 'timeline, minutes (this example)', text: `0     5xx errors start\n${o.detect}${' '.repeat(Math.max(1, 6 - String(o.detect).length))}first alert (${o.delay} delay + ${s.freq} check)\n${AZMON_INCIDENT}    fixed\n${o.lastMet}${' '.repeat(Math.max(1, 6 - String(o.lastMet).length))}last check that fires (lookback ${AZMON_LOOKBACK})\n${s.resolve ? `${o.resolvedAt}${' '.repeat(Math.max(1, 6 - String(o.resolvedAt).length))}resolved notification` : '      no resolve: stateless'}\nnotifications: ${noticeText(o)}` },
  ]
}
