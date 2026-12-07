import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Finding CPUs that compute wrong answers: testing during maintenance drains and inside production (Meta) ──
//
// Dixit et al., Detecting silent data corruptions in the wild (arXiv 2203.08989, 2022) and Meta's engineering post
// of 17 March 2022 about it: a silent data corruption (SDC) leaves no record in system logs; Meta's earlier study
// found an SDC occurrence rate of about one in a thousand silicon devices. Out-of-production testing (Fleetscanner)
// piggybacks on maintenance that already drains a machine: firmware upgrades, kernel upgrades, provisioning,
// repair. Its tests run for minutes, and machines that fail go to a quarantine pool. A machine goes through it on
// average once every 180 days; sensitive tiers can be tested more often, and each maintenance is lengthened by the
// test. In-production testing (Ripple) runs tests of hundreds of milliseconds next to the workload, always on.
// For one CPU defect family (Table 1): Ripple finds 70 percent of the detected faults within 15 days, which
// Fleetscanner takes about 6 months to cover; 23 percent are found only by Fleetscanner and 7 percent only by Ripple.
// Meta's 2021 post: one CPU core returned Int(1.1^53) = 0, so files were skipped and a database lost rows.
//
// Simplifications, all this example's: a fleet of 100000 machines with exactly 1 defective CPU in 1000 (100); the
// 70/23/7 split of one defect family applies to every defect; a fault Ripple finds is found 15 days after it starts
// corrupting (the paper's bound for 70 percent, and it gives no time for the 7 percent only Ripple finds); a fault
// Fleetscanner finds waits on average half the maintenance cadence for the next drain; a fault neither finds corrupts
// for the whole year (365 days). Each Fleetscanner test adds 10 minutes to a drain. Ripple's own cost, a small
// per-workload footprint Meta keeps below a threshold, is described but not counted.

export interface CbfirmSetup { fleetscanner: boolean; ripple: boolean; cadence: number }

/** This example's fleet and the paper's one-in-a-thousand rate. */
export const CBFIRM_FLEET = 100000
export const CBFIRM_DEFECTIVE = CBFIRM_FLEET / 1000
/** Table 1, one CPU defect family: share found by both, only by Fleetscanner, only by Ripple (percent). */
export const CBFIRM_SPLIT = { both: 70, fleetscannerOnly: 23, rippleOnly: 7 }
/** Ripple finds its 70 percent within 15 days. */
export const CBFIRM_RIPPLE_DAYS = 15
/** This example's: minutes a Fleetscanner test adds to a drain. */
export const CBFIRM_TEST_MIN = 10
export const CBFIRM_YEAR = 365

export function cbfirmParams(params: Params): CbfirmSetup {
  return {
    fleetscanner: Boolean(p(params, 'fleetscanner', true)),
    ripple: Boolean(p(params, 'ripple', false)),
    cadence: Number(p(params, 'cadence', 180)),
  }
}

export function cbfirmOutcome(s: CbfirmSetup) {
  const n = CBFIRM_DEFECTIVE
  const share = (pct: number) => Math.round((n * pct) / 100)
  // Ripple catches what it can see quickly; Fleetscanner catches what is left at the next drain.
  const fast = s.ripple ? share(CBFIRM_SPLIT.both + CBFIRM_SPLIT.rippleOnly) : 0
  const slow = s.fleetscanner ? share(s.ripple ? CBFIRM_SPLIT.fleetscannerOnly : CBFIRM_SPLIT.both + CBFIRM_SPLIT.fleetscannerOnly) : 0
  const missed = n - fast - slow
  const waitSlow = s.cadence / 2
  const machineDays = fast * CBFIRM_RIPPLE_DAYS + slow * waitSlow + missed * CBFIRM_YEAR
  const drainsPerYear = s.fleetscanner ? (CBFIRM_FLEET * CBFIRM_YEAR) / s.cadence : 0
  const testHours = Math.round((drainsPerYear * CBFIRM_TEST_MIN) / 60)
  return {
    ...s,
    defective: n,
    fast,
    slow,
    missed,
    caught: fast + slow,
    waitSlow,
    worstSlow: s.cadence,
    machineDays,
    drainsPerYear: Math.round(drainsPerYear),
    testHours,
  }
}

type Step = (ctx: SimContext) => void

function cbfirmSteps(s: CbfirmSetup): Step[] {
  const o = cbfirmOutcome(s)
  const serve: Step = (ctx) => {
    ctx.emit({ hops: ['fleet', 'maint'], color: COLORS.request, tag: 'drain: firmware upgrade' })
    ctx.log('fleet', `${CBFIRM_FLEET} machines; about 1 CPU in 1000 computes some answers wrong: ${o.defective} here`, 'info')
    ctx.log('fleet', 'a wrong answer leaves no trace in the system logs', 'warn')
  }
  const drain: Step = (ctx) => {
    if (s.fleetscanner) {
      ctx.emit({ hops: ['maint', 'fscan'], color: COLORS.request, tag: `test, ${CBFIRM_TEST_MIN} min`, back: true, backColor: COLORS.hit, backTag: 'pass: undrain' })
      ctx.log('maint', `drained for firmware or kernel upgrade, about every ${s.cadence} days per machine`, 'info')
      ctx.log('fscan', `Fleetscanner runs its tests while the machine is drained`, 'info')
    } else {
      ctx.emit({ hops: ['maint', 'fleet'], color: COLORS.sync, tag: 'upgraded, untested' })
      ctx.log('maint', 'maintenance runs without silent error tests', 'warn')
    }
  }
  const ripple: Step = (ctx) => {
    if (s.ripple) {
      ctx.emit({ hops: ['fleet', 'ripple'], color: COLORS.sync, tag: 'test next to workload', back: true, backColor: COLORS.hit, backTag: 'expected result' })
      ctx.log('ripple', 'Ripple: tests of hundreds of ms, co-located with the workload, always on', 'info')
    } else {
      ctx.emit({ hops: ['fleet', 'ripple'], color: COLORS.request, tag: 'Ripple off', dropAt: 0.5, dropTag: 'not tested' })
      ctx.log('ripple', 'no in-production testing', 'warn')
    }
  }
  const catchStep: Step = (ctx) => {
    if (o.fast) {
      ctx.emit({ hops: ['ripple', 'quarantine'], color: COLORS.miss, tag: `${o.fast} within 15 days` })
      ctx.log('ripple', `${o.fast} defective machines caught within ${CBFIRM_RIPPLE_DAYS} days`, 'ok')
    }
    if (o.slow) {
      ctx.emit({ hops: ['fscan', 'quarantine'], color: COLORS.miss, tag: `${o.slow} at next drain`, delay: 0.3 })
      ctx.log('fscan', `${o.slow} caught at the next drain: ${o.waitSlow} days on average, up to ${o.worstSlow}`, 'ok')
    }
    if (!o.caught) ctx.log('quarantine', 'nothing reaches quarantine', 'err')
  }
  const after: Step = (ctx) => {
    if (o.missed) {
      ctx.emit({ hops: ['fleet', 'ripple'], color: COLORS.error, tag: `${o.missed} never caught`, dropAt: 0.6, dropTag: 'wrong answers' })
      ctx.log('fleet', `${o.missed} defective machines keep serving wrong answers all year`, 'err')
    } else {
      ctx.emit({ hops: ['quarantine', 'maint'], color: COLORS.sync, tag: 'repair or swap' })
      ctx.log('quarantine', `all ${o.caught} defective machines quarantined for repair`, 'ok')
    }
    ctx.log('fleet', `undetected machine-days this year: ${o.machineDays}`, o.missed ? 'warn' : 'info')
  }
  return [serve, drain, ripple, catchStep, after, () => {}]
}

/** One step of a machine's year per cycle: drain, test, test in production, quarantine. */
export function cbfirmCycle(round: number, ctx: SimContext) {
  const steps = cbfirmSteps(cbfirmParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function cbfirmStats(ctx: SimContext): Stat[] {
  const o = cbfirmOutcome(cbfirmParams(ctx.params))
  return [
    { node: 'fleet', label: 'Undetected machine-days', value: String(o.machineDays), num: o.machineDays, tone: o.machineDays > 5000 ? 'bad' : 'neutral' },
    { node: 'fleet', label: 'Never caught', value: String(o.missed), num: o.missed, tone: o.missed ? 'bad' : 'good', failure: o.missed ? `${o.missed} defective CPUs never tested out` : undefined },
    { node: 'fleet', label: 'Defective CPUs', value: String(o.defective), num: o.defective },
    { node: 'maint', label: 'Test hours drained, a year', value: String(o.testHours), num: o.testHours },
    { node: 'maint', label: 'Drained every', value: `${o.cadence} days`, num: o.cadence },
    { node: 'fscan', label: 'Caught at maintenance', value: String(o.slow), num: o.slow },
    { node: 'ripple', label: 'Caught within 15 days', value: String(o.fast), num: o.fast, tone: o.fast ? 'good' : 'neutral' },
    { node: 'quarantine', label: 'Quarantined', value: String(o.caught), num: o.caught },
  ]
}

export function cbfirmConfig(ctx: SimContext): ConfigFile[] {
  const s = cbfirmParams(ctx.params)
  const o = cbfirmOutcome(s)
  return [{
    node: 'maint',
    path: 'fleet testing policy',
    text: [
      `fleetscanner: ${s.fleetscanner ? 'on' : 'off'}  # tests during maintenance drains`,
      `maintenance cadence: ${s.cadence} days per machine`,
      `test time per drain: ${CBFIRM_TEST_MIN} min (this example)`,
      `ripple: ${s.ripple ? 'on' : 'off'}  # tests of hundreds of ms in production`,
      'on failure: route machine to quarantine pool',
    ].join('\n'),
  }, {
    node: 'fleet',
    path: 'this example',
    text: [
      `${CBFIRM_FLEET} machines, 1 in 1000 defective: ${o.defective}`,
      `caught within 15 days (Ripple): ${o.fast}`,
      `caught at next drain (Fleetscanner): ${o.slow}, ${o.waitSlow} days on average`,
      `never caught: ${o.missed}, 365 days each`,
      `undetected machine-days: ${o.machineDays}`,
      `drained test hours a year: ${o.testHours}`,
    ].join('\n'),
  }]
}
