import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Quotas as admission control (Borg) ──
//
// Verma et al., Large-scale cluster management at Google with Borg (EuroSys 2015), section 2.5: quota is a vector of
// resource quantities at a priority for a period of time, e.g. 20 TiB of RAM at prod priority; quota-checking is part
// of admission control, not scheduling, so jobs with insufficient quota are rejected on submission; prod quota is
// limited to the cell's actual resources, so a prod job that fits its quota can expect to run, modulo fragmentation
// and constraints; quota is over-sold at lower priorities: every user has infinite quota at priority zero, but a
// low-priority job may be admitted and stay pending for lack of resources. The 20 TiB is the paper's example.

export const PROD_QUOTA = 20
export interface BqSetup { priority: string; request: number; spare: number }

export function bqParams(params: Params): BqSetup {
  return { priority: String(p(params, 'priority', 'prod')), request: Number(p(params, 'request', 10)), spare: Number(p(params, 'spare', 40)) }
}

export function bqOutcome(s: BqSetup) {
  const prod = s.priority === 'prod'
  const admitted = prod ? s.request <= PROD_QUOTA : true
  const running = admitted && (prod || s.request <= s.spare)
  const state = !admitted ? 'Rejected' : running ? 'Running' : 'Pending'
  return { prod, admitted, running, state, quotaLeft: prod && admitted ? PROD_QUOTA - s.request : PROD_QUOTA }
}

/** A job is submitted; admission checks quota at its priority; the scheduler then looks for machines. */
export function bqCycle(round: number, ctx: SimContext) {
  const s = bqParams(ctx.params)
  const o = bqOutcome(s)
  ctx.emit({ hops: ['user', 'admission'], color: COLORS.request, tag: `${s.request} TiB at ${o.prod ? 'prod' : 'priority 0'}` })
  if (!o.admitted) {
    ctx.emit({ hops: ['admission', 'user'], color: COLORS.miss, tag: 'insufficient quota', delay: 0.5 })
  } else {
    ctx.emit({ hops: ['admission', 'scheduler'], color: COLORS.hit, tag: 'admitted', delay: 0.5 })
    ctx.emit({ hops: ['scheduler', 'cell'], color: o.running ? COLORS.hit : COLORS.miss, tag: o.running ? 'placed' : 'no room: pending', delay: 1 })
  }
  if (round % 2 === 0) ctx.log(o.admitted ? 'scheduler' : 'admission', `${s.request} TiB RAM at ${o.prod ? 'prod priority' : 'priority 0'}: ${o.state.toLowerCase()}`, o.running ? 'ok' : 'warn')
  return 2.4
}

export function bqStats(ctx: SimContext): Stat[] {
  const s = bqParams(ctx.params)
  const o = bqOutcome(s)
  return [
    { node: 'user', label: 'Prod quota left (TiB)', value: String(o.quotaLeft), num: o.quotaLeft },
    { node: 'admission', label: 'Admitted', value: o.admitted ? 'Yes' : 'No', num: Number(o.admitted), tone: o.admitted ? 'good' : 'bad' },
    { node: 'cell', label: 'Running', value: o.running ? 'Yes' : 'No', num: Number(o.running), tone: o.running ? 'good' : 'bad' },
    { node: 'scheduler', label: 'Job state', value: o.state },
    { node: 'cell', label: 'Spare RAM (TiB)', value: String(s.spare), num: s.spare },
  ]
}

export function bqConfig(ctx: SimContext): ConfigFile[] {
  const s = bqParams(ctx.params)
  const o = bqOutcome(s)
  return [
    { node: 'admission', path: 'quota', text: `prod: ${PROD_QUOTA} TiB of RAM for this period\npriority 0: no limit (over-sold)\nrequest: ${s.request} TiB at ${o.prod ? 'prod' : 'priority 0'} -> ${o.admitted ? 'admit' : 'reject on submission'}` },
    { node: 'scheduler', path: 'placement', text: o.prod ? 'prod quota is limited to real cell capacity:\nan admitted prod job can expect to run' : `low priority uses spare capacity: ${s.spare} TiB free\n${o.running ? 'placed' : 'admitted but pending until room frees up'}` },
  ]
}
