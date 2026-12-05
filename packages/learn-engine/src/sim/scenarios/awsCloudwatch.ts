import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── How a CloudWatch metric alarm evaluates ──
//
// Amazon CloudWatch User Guide, "Alarm evaluation": Period is the length of time used to create each data point;
// Evaluation Periods (N) is the number of most recent data points to evaluate; Datapoints to Alarm (M) is how many of
// them must be breaching for the ALARM state, and they need not be consecutive. An alarm with a period of a minute or
// more is evaluated every minute. "Configuring how CloudWatch alarms treat missing data": a data point is not
// breaching, breaching or missing; TreatMissingData is missing (the default), notBreaching, breaching or ignore.
// CloudWatch retrieves more data points than N, the evaluation range (5 in the guide's examples with N = 3); with at
// least N real data points in the range it evaluates the most recent N real ones, and only with fewer does it fill
// the gap with the chosen treatment. With every data point in the range missing, "missing" gives INSUFFICIENT_DATA,
// "ignore" keeps the current state, "breaching" gives ALARM and "notBreaching" gives OK. Actions run only when the
// state changes.
//
// Here one Linux server's CloudWatch agent publishes mem_used_percent every 60 seconds (the agent's default
// interval) and an alarm watches the Average against a threshold of 80 with N = 3. Three incidents are replayed
// against the alarm you configure: a 1-minute spike to 95 from 40, a leak that holds 95, and a frozen host that stops
// reporting. These workload numbers are this example's. Simplifications: the model works in whole periods that start
// with the incident, while a real alarm slides its window every minute; the evaluation range is 5 data points for
// both periods, though the guide says the exact number depends on the period; delivery delay of metric data is
// ignored; and the guide's "premature alarm state" rule for a breaching data point followed only by missing ones
// is not modelled, because no incident here produces that pattern.

export interface CwalarmSetup { period: number; m: number; missing: string }
export type CwPoint = 'ok' | 'breach' | 'none'
export type CwState = 'OK' | 'ALARM' | 'INSUFFICIENT_DATA'

export const CW_EVALUATION_PERIODS = 3
export const CW_RANGE = 5
export const CW_THRESHOLD = 80
export const CW_NORMAL = 40
export const CW_HIGH = 95
export const CW_SPIKE_MINUTES = 1

export function cwalarmParams(params: Params): CwalarmSetup {
  return { period: Number(p(params, 'period', '60')), m: Number(p(params, 'm', 1)), missing: String(p(params, 'missing', 'missing')) }
}

/** One evaluation, by the user guide's rules: `points` are the data points so far, oldest first. */
export function cwalarmState(points: CwPoint[], m: number, missing: string, current: CwState, n = CW_EVALUATION_PERIODS): CwState {
  const real = points.slice(-CW_RANGE).filter((point) => point !== 'none')
  const evaluated = real.slice(-n)
  const breaching = evaluated.filter((point) => point === 'breach').length
  if (real.length >= n) return breaching >= m ? 'ALARM' : 'OK'
  const filled = n - real.length
  if (missing === 'breaching') return breaching + filled >= m ? 'ALARM' : 'OK'
  if (missing === 'notBreaching') return breaching >= m ? 'ALARM' : 'OK'
  if (breaching >= m) return 'ALARM'
  if (real.length === 0) return missing === 'ignore' ? current : 'INSUFFICIENT_DATA'
  return 'OK'
}

/** Replays an incident's data points after a healthy history; returns each state change as [data point number, state]. */
function replay(incident: CwPoint[], s: CwalarmSetup) {
  const points: CwPoint[] = Array.from({ length: CW_RANGE }, () => 'ok')
  let state: CwState = 'OK'
  const changes: [number, CwState][] = []
  incident.forEach((point, i) => {
    points.push(point)
    const next = cwalarmState(points, s.m, s.missing, state)
    if (next !== state) changes.push([i + 1, next])
    state = next
  })
  return changes
}

export function cwalarmOutcome(s: CwalarmSetup) {
  const minutes = s.period / 60
  const spikeValue = Math.round((CW_HIGH * CW_SPIKE_MINUTES + CW_NORMAL * (minutes - CW_SPIKE_MINUTES)) / minutes)
  const spikePoint: CwPoint = spikeValue > CW_THRESHOLD ? 'breach' : 'ok'
  const spike = replay([spikePoint, 'ok', 'ok', 'ok', 'ok'], s)
  const fault = replay(['breach', 'breach', 'breach', 'breach', 'breach'], s)
  const silent = replay(['none', 'none', 'none', 'none', 'none', 'none'], s)
  const spikeAlarm = spike.find(([, state]) => state === 'ALARM')
  const spikeClear = spike.find(([, state]) => state === 'OK')
  const faultAlarm = fault.find(([, state]) => state === 'ALARM')!
  const silentChange = silent[0]
  const silentState: CwState = silentChange ? silentChange[1] : 'OK'
  const falseAlarms = spikeAlarm ? 1 : 0
  const notified = 1 + (silentState === 'ALARM' ? 1 : 0)
  return {
    minutes, spikeValue, falseAlarms, silentState, notified,
    spikeAlarmMinutes: spikeAlarm && spikeClear ? (spikeClear[0] - spikeAlarm[0]) * minutes : 0,
    faultPoints: faultAlarm[0],
    faultMinutes: faultAlarm[0] * minutes,
    silentPoints: silentChange ? silentChange[0] : 0,
    silentMinutes: silentChange ? silentChange[0] * minutes : 0,
    pages: falseAlarms + notified,
    interval: CW_EVALUATION_PERIODS * minutes,
  }
}

const rule = (s: CwalarmSetup) => `${s.m} out of ${CW_EVALUATION_PERIODS}`

/** Each cycle replays the three incidents against the alarm: a spike, a leak, a frozen host, then a pause. */
export function cwalarmCycle(round: number, ctx: SimContext) {
  const s = cwalarmParams(ctx.params)
  const o = cwalarmOutcome(s)
  const turn = round % 5
  if (turn === 4) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['host', 'metrics'], color: COLORS.request, tag: `mem ${CW_NORMAL}%` })
    ctx.emit({ hops: ['metrics', 'alarm'], color: COLORS.sync, tag: `Average ${CW_NORMAL}%`, delay: 0.5 })
    ctx.log('alarm', `OK: ${CW_NORMAL}% is under ${CW_THRESHOLD}%; one data point every ${o.minutes} min, ${rule(s)} must breach`, 'ok')
  } else if (turn === 1) {
    ctx.emit({ hops: ['host', 'metrics'], color: COLORS.request, tag: `${CW_HIGH}% for 1 min` })
    ctx.emit({ hops: ['metrics', 'alarm'], color: o.spikeValue > CW_THRESHOLD ? COLORS.miss : COLORS.sync, tag: `Average ${o.spikeValue}%`, delay: 0.5 })
    if (o.falseAlarms) ctx.emit({ hops: ['alarm', 'sns', 'oncall'], color: COLORS.error, tag: 'ALARM for a spike', delay: 1 })
    ctx.log('alarm', o.falseAlarms
      ? `spike: 1 breaching data point is enough for ${rule(s)}; ALARM for ${o.spikeAlarmMinutes} min, a false alarm`
      : o.spikeValue > CW_THRESHOLD ? `spike: 1 breaching data point, ${rule(s)} needs ${s.m}; stays OK` : `spike: the ${o.minutes}-minute Average is ${o.spikeValue}%, not breaching; stays OK`, o.falseAlarms ? 'err' : 'ok')
  } else if (turn === 2) {
    ctx.emit({ hops: ['host', 'metrics'], color: COLORS.request, tag: `${CW_HIGH}% and staying` })
    ctx.emit({ hops: ['metrics', 'alarm'], color: COLORS.miss, tag: `${o.faultPoints} breaching`, delay: 0.5 })
    ctx.emit({ hops: ['alarm', 'sns', 'oncall'], color: COLORS.miss, tag: `ALARM after ${o.faultMinutes} min`, delay: 1 })
    ctx.log('alarm', `leak: ${o.faultPoints} breaching data point${o.faultPoints > 1 ? 's' : ''} x ${o.minutes} min = ALARM after ${o.faultMinutes} min`, 'warn')
  } else {
    ctx.emit({ hops: ['metrics', 'alarm'], color: COLORS.sync, tag: 'no data points' })
    if (o.silentState === 'ALARM') ctx.emit({ hops: ['alarm', 'sns', 'oncall'], color: COLORS.miss, tag: `ALARM after ${o.silentMinutes} min`, delay: 0.6 })
    ctx.log('host', 'frozen: the agent stops publishing, so every new data point is missing', 'err')
    ctx.log('alarm', o.silentState === 'ALARM'
      ? `missing treated as breaching: ALARM after ${o.silentPoints} missing data points, ${o.silentMinutes} min`
      : o.silentState === 'INSUFFICIENT_DATA' ? `all ${CW_RANGE} data points in the evaluation range missing after ${o.silentMinutes} min: INSUFFICIENT_DATA, no alarm action`
        : `treat missing data as ${s.missing}: the alarm stays OK while the host is down`, o.silentState === 'ALARM' ? 'warn' : 'err')
  }
  return 1.3
}

export function cwalarmStats(ctx: SimContext): Stat[] {
  const s = cwalarmParams(ctx.params)
  const o = cwalarmOutcome(s)
  const silent = o.silentState === 'ALARM' ? `ALARM after ${o.silentMinutes} min` : o.silentState === 'INSUFFICIENT_DATA' ? 'INSUFFICIENT_DATA' : 'still OK'
  return [
    { node: 'alarm', label: 'Fault alarm after', value: `${o.faultMinutes} min`, num: o.faultMinutes },
    { node: 'alarm', label: 'False alarms', value: String(o.falseAlarms), num: o.falseAlarms, tone: o.falseAlarms ? 'bad' : 'good' },
    { node: 'alarm', label: 'Silent host', value: silent, tone: o.silentState === 'ALARM' ? 'good' : 'bad' },
    { node: 'metrics', label: 'Spike data point', value: `${o.spikeValue}%`, num: o.spikeValue, tone: o.spikeValue > CW_THRESHOLD ? 'bad' : 'good' },
    { node: 'metrics', label: 'Evaluation interval', value: `${o.interval} min`, num: o.interval },
    { node: 'sns', label: 'Incidents notified', value: `${o.notified} of 2`, num: o.notified, tone: o.notified === 2 ? 'good' : 'bad' },
    { node: 'oncall', label: 'Pages received', value: String(o.pages), num: o.pages },
    { node: 'host', label: 'Agent reports every', value: '60 s', num: 60 },
  ]
}

export function cwalarmConfig(ctx: SimContext): ConfigFile[] {
  const s = cwalarmParams(ctx.params)
  const o = cwalarmOutcome(s)
  const mark = (count: number, sign: string) => Array.from({ length: CW_RANGE }, (_, i) => (i < CW_RANGE - count ? '0' : sign)).join(' ')
  const shown = o.silentPoints || CW_RANGE
  return [
    { node: 'alarm', path: 'aws cloudwatch put-metric-alarm', text: `--namespace CWAgent --metric-name mem_used_percent\n--statistic Average --period ${s.period}\n--threshold ${CW_THRESHOLD} --comparison-operator GreaterThanThreshold\n--evaluation-periods ${CW_EVALUATION_PERIODS} --datapoints-to-alarm ${s.m}\n--treat-missing-data ${s.missing}` },
    { node: 'metrics', path: 'data points, newest on the right', text: `0 not breaching, X breaching, - missing\nspike:  0 0 0 0 ${o.spikeValue > CW_THRESHOLD ? 'X' : '0'}   (Average ${o.spikeValue}%)\nleak:   ${mark(o.faultPoints, 'X')}   -> ALARM after ${o.faultMinutes} min\nfrozen: ${mark(Math.min(shown, CW_RANGE), '-')}   -> ${o.silentState === 'OK' ? 'still OK' : `${o.silentState} after ${o.silentMinutes} min`}` },
  ]
}
