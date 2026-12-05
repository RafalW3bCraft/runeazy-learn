import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Autoscale rules for a Virtual Machine Scale Set, and flapping ──
//
// Microsoft Learn (Azure Monitor: Understand autoscale settings; Flapping in Autoscale; Best practices for autoscale;
// Virtual Machine Scale Sets: Tutorial, autoscale a scale set with the Azure CLI):
// - An autoscale setting has a profile with minimum, maximum and default instance counts, and rules usually in pairs:
//   one to scale out, one to scale in. Autoscale never goes above the maximum or below the minimum.
// - The CLI tutorial sets default and minimum 2, maximum 10, scales out by 3 when "Percentage CPU > 70 avg 5m" and
//   scales in by 1 when "Percentage CPU < 30 avg 5m". The settings example uses a cooldown of PT5M; a rule is not
//   eligible to start another scale action until its cooldown has passed since the most recent scale action.
// - The autoscale job runs every 30 to 60 seconds. Scale-out rules are evaluated first; scale-in happens only if no
//   scale-out rule fires.
// - Before a scale-in, autoscale estimates whether the result would trigger a scale-out (flapping). If so it skips the
//   scale-in and re-evaluates at the next run (activity log: Flapping), or scales in by fewer instances than the rule
//   says, searching the counts above the target for one that stays within the thresholds (FlappingOccurred). The check
//   is never made for scale-out. Small margins between thresholds and scaling by more than one instance cause it.
//
// This example's numbers, not Microsoft's: each VM serves 100 requests a second at 100% CPU, so average CPU is
// traffic / (instances x 100), capped at 100%. A peak of 520 requests a second lasts an hour, then traffic drops to
// 150 for an hour. Simplifications: the job runs once a minute; a rule first fires 5 minutes after the traffic level
// changes (its 5-minute window has filled); new VMs are serving by the next evaluation; CPU is exactly proportional to
// traffic, which is also how the flapping estimate is made here.

export interface VmssSetup { scaleIn: number; step: number; max: number }

export const VMSS_MIN = 2
export const VMSS_OUT = 70
export const VMSS_OUT_STEP = 3
export const VMSS_COOLDOWN = 5
export const VMSS_WINDOW = 5
export const VMSS_PER_VM = 100
export const VMSS_PEAK = 520
export const VMSS_QUIET = 150
export const VMSS_PHASE = 60

export function azvmParams(params: Params): VmssSetup {
  return { scaleIn: Number(p(params, 'scaleIn', '30')), step: Number(p(params, 'step', '1')), max: Number(p(params, 'max', '10')) }
}

const cpu = (traffic: number, n: number) => Math.min(100, (traffic / (n * VMSS_PER_VM)) * 100)
const one = (x: number) => Math.round(x * 10) / 10

export interface VmssEvent { t: number; kind: 'out' | 'in' | 'adjusted' | 'skipped'; from: number; to: number; target: number }

export function azvmOutcome(s: VmssSetup) {
  let n = VMSS_MIN
  let last = -Infinity
  const events: VmssEvent[] = []
  let peakAt = 0
  let quietAt = VMSS_PHASE
  for (let t = 0; t < 2 * VMSS_PHASE; t++) {
    const quiet = t >= VMSS_PHASE
    const traffic = quiet ? VMSS_QUIET : VMSS_PEAK
    if (t - (quiet ? VMSS_PHASE : 0) < VMSS_WINDOW) continue
    if (t - last < VMSS_COOLDOWN) continue
    const avg = cpu(traffic, n)
    if (avg > VMSS_OUT) {
      if (n < s.max) {
        const to = Math.min(s.max, n + VMSS_OUT_STEP)
        events.push({ t, kind: 'out', from: n, to, target: to })
        n = to; last = t; peakAt = t
      }
    } else if (avg < s.scaleIn && n > VMSS_MIN) {
      const target = Math.max(VMSS_MIN, n - s.step)
      let to = 0
      for (let c = target; c < n; c++) if (cpu(traffic, c) <= VMSS_OUT) { to = c; break }
      if (!to) events.push({ t, kind: 'skipped', from: n, to: n, target })
      else {
        events.push({ t, kind: to === target ? 'in' : 'adjusted', from: n, to, target })
        n = to; last = t; quietAt = t
      }
    }
  }
  const peakN = events.filter((e) => e.t < VMSS_PHASE).reduce((m, e) => Math.max(m, e.to), VMSS_MIN)
  const quietN = n
  const skipped = events.filter((e) => e.kind === 'skipped').length
  const adjusted = events.filter((e) => e.kind === 'adjusted').length
  const scaleIns = events.filter((e) => e.kind === 'in' || e.kind === 'adjusted').length
  const peakCpu = Math.round(cpu(VMSS_PEAK, peakN))
  const quietCpu = Math.round(cpu(VMSS_QUIET, quietN))
  const firstSkip = events.find((e) => e.kind === 'skipped')
  return {
    events, peakN, quietN, skipped, adjusted, scaleIns, peakCpu, quietCpu,
    peakMinutes: peakAt,
    quietMinutes: quietAt - VMSS_PHASE,
    dropped: Math.max(0, VMSS_PEAK - peakN * VMSS_PER_VM),
    atMax: peakN === s.max && cpu(VMSS_PEAK, peakN) > VMSS_OUT,
    blockedEstimate: firstSkip ? one(cpu(VMSS_QUIET, firstSkip.target)) : 0,
    log: skipped && adjusted ? 'Flapping, FlappingOccurred' : skipped ? 'Flapping' : adjusted ? 'FlappingOccurred' : 'scale actions only',
  }
}

/** One cycle per scale event across the two hours, then a pause. */
export function azvmCycle(round: number, ctx: SimContext) {
  const s = azvmParams(ctx.params)
  const o = azvmOutcome(s)
  const shown = o.events.filter((e, i, a) => e.kind !== 'skipped' || a.findIndex((x) => x.kind === 'skipped') === i)
  const span = shown.length + 3
  const t = round % span
  if (t >= span - 1) return 1.4
  if (t === 0) {
    ctx.emit({ hops: ['users', 'lb'], color: COLORS.request, tag: `${VMSS_PEAK} req/s`, delay: 0 })
    ctx.emit({ hops: ['lb', 'vmss'], color: COLORS.request, tag: `${VMSS_MIN} VMs`, back: true, backColor: COLORS.miss, delay: 0.4 })
    ctx.log('autoscale', `peak: ${VMSS_PEAK} req/s on ${VMSS_MIN} VMs, Percentage CPU 100% > ${VMSS_OUT}%`, 'warn')
    return 1.3
  }
  const e = shown[t - 1]
  if (!e) {
    ctx.emit({ hops: ['users', 'lb'], color: COLORS.request, tag: `${VMSS_QUIET} req/s` })
    ctx.emit({ hops: ['lb', 'vmss'], color: COLORS.request, tag: `${o.quietN} VMs at ${o.quietCpu}%`, back: true, backColor: COLORS.hit, delay: 0.4 })
    ctx.log('autoscale', `quiet hour ends on ${o.quietN} VMs at ${o.quietCpu}% CPU; ${o.skipped} scale-ins skipped`, o.skipped ? 'warn' : 'ok')
    return 1.3
  }
  const quiet = e.t >= VMSS_PHASE
  const traffic = quiet ? VMSS_QUIET : VMSS_PEAK
  ctx.emit({ hops: ['users', 'lb'], color: COLORS.request, tag: `${traffic} req/s` })
  ctx.emit({ hops: ['vmss', 'autoscale'], color: COLORS.sync, tag: `CPU ${Math.round(cpu(traffic, e.from))}%`, delay: 0.2 })
  if (e.kind === 'out') {
    const short = Math.max(0, VMSS_PEAK - e.from * VMSS_PER_VM)
    if (short) ctx.emit({ hops: ['lb', 'users'], color: COLORS.error, tag: `${short} req/s dropped`, reply: true, delay: 0.6 })
    ctx.emit({ hops: ['autoscale', 'vmss'], color: COLORS.sync, tag: `scale out to ${e.to}`, delay: 0.8 })
    ctx.emit({ hops: ['autoscale', 'log'], color: COLORS.sync, tag: 'scale up', delay: 1 })
    ctx.log('autoscale', `minute ${e.t}: CPU above ${VMSS_OUT}%, scale out ${e.from} -> ${e.to}${e.to === s.max ? ' (maximum)' : ''}`, short ? 'warn' : 'info')
  } else if (e.kind === 'skipped') {
    ctx.emit({ hops: ['autoscale', 'log'], color: COLORS.error, tag: 'Flapping', delay: 0.8 })
    ctx.log('autoscale', `minute ${e.t}: scale in ${e.from} -> ${e.target} would give ${one(cpu(traffic, e.target))}% > ${VMSS_OUT}%; skipped (${o.skipped} times this hour)`, 'err')
  } else {
    ctx.emit({ hops: ['autoscale', 'vmss'], color: COLORS.sync, tag: `scale in to ${e.to}`, delay: 0.8 })
    ctx.emit({ hops: ['autoscale', 'log'], color: e.kind === 'adjusted' ? COLORS.miss : COLORS.sync, tag: e.kind === 'adjusted' ? 'FlappingOccurred' : 'scale down', delay: 1 })
    ctx.log('autoscale', e.kind === 'adjusted' ? `minute ${e.t}: rule says ${e.from} -> ${e.target}, which would flap; scaled to ${e.to} instead` : `minute ${e.t}: CPU below ${s.scaleIn}%, scale in ${e.from} -> ${e.to}`, e.kind === 'adjusted' ? 'warn' : 'info')
  }
  return 1.3
}

export function azvmStats(ctx: SimContext): Stat[] {
  const s = azvmParams(ctx.params)
  const o = azvmOutcome(s)
  return [
    { node: 'autoscale', label: 'Instances after the peak', value: String(o.quietN), num: o.quietN, tone: o.quietN > 3 ? 'bad' : 'good' },
    { node: 'autoscale', label: 'Scale-ins skipped', value: String(o.skipped), num: o.skipped, tone: o.skipped ? 'bad' : 'good' },
    { node: 'vmss', label: 'Peak instances', value: String(o.peakN), num: o.peakN },
    { node: 'vmss', label: 'Peak average CPU', value: `${o.peakCpu}%`, num: o.peakCpu, tone: o.peakCpu > VMSS_OUT ? 'bad' : 'good' },
    { node: 'vmss', label: 'Quiet average CPU', value: `${o.quietCpu}%`, num: o.quietCpu },
    { node: 'lb', label: 'Dropped at full scale', value: `${o.dropped}/s`, num: o.dropped, tone: o.dropped ? 'bad' : 'good' },
    { node: 'log', label: 'Flapping entries', value: o.log, num: o.skipped + o.adjusted, tone: o.skipped ? 'bad' : 'good' },
    { node: 'users', label: 'Peak traffic', value: `${VMSS_PEAK}/s`, num: VMSS_PEAK },
  ]
}

export function azvmConfig(ctx: SimContext): ConfigFile[] {
  const s = azvmParams(ctx.params)
  const o = azvmOutcome(s)
  return [
    { node: 'autoscale', path: 'autoscale setting', text: `capacity: minimum ${VMSS_MIN}, maximum ${s.max}, default ${VMSS_MIN}\nscale out: Percentage CPU > ${VMSS_OUT} avg ${VMSS_WINDOW}m, increase by ${VMSS_OUT_STEP}, cooldown PT${VMSS_COOLDOWN}M\nscale in: Percentage CPU < ${s.scaleIn} avg ${VMSS_WINDOW}m, decrease by ${s.step}, cooldown PT${VMSS_COOLDOWN}M` },
    { node: 'vmss', path: 'this example', text: `${VMSS_PER_VM} req/s per VM at 100% CPU\ntraffic: ${VMSS_PEAK} req/s for an hour, then ${VMSS_QUIET} req/s\npeak ${VMSS_PEAK} req/s: ${o.peakN} VMs at ${o.peakCpu}%\nquiet ${VMSS_QUIET} req/s: ${o.quietN} VMs at ${o.quietCpu}%\nscale-ins: ${o.scaleIns}, adjusted ${o.adjusted}, skipped ${o.skipped}` },
  ]
}
