import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'
import { cycledScenario } from './cycled'

// ── Amdahl's law and Gustafson's scaled speedup ──
//
// Fixed-size speedup (Amdahl 1967, in the form Gustafson 1988 gives): with serial fraction s and parallel fraction
// p = 1 - s of a one-processor run, N processors give 1 / (s + p / N), never more than 1 / s. Scaled speedup
// (Gustafson 1988, after E. Barsis): if the parallel work grows with N so that run time stays constant, and s is the
// serial share of the parallel run, speedup is N + (1 - N) s. Sandia measured 1021, 1020 and 1016 on a
// 1024-processor hypercube for applications with s = 0.4% to 0.8%.

export interface AmdSetup { cores: number; serial: number; model: string }

export function amdParams(params: Params): AmdSetup {
  return { cores: Number(p(params, 'cores', 1024)), serial: Number(p(params, 'serial', 1)), model: String(p(params, 'model', 'fixed')) }
}

export function amdOutcome(a: AmdSetup) {
  const s = a.serial / 100
  const n = a.cores
  const fixed = 1 / (s + (1 - s) / n)
  const scaled = n + (1 - n) * s
  const scaledMode = a.model === 'scaled'
  const speedup = scaledMode ? scaled : fixed
  const serialShare = scaledMode ? s : s / (s + (1 - s) / n)
  return {
    s, n, fixed, scaled, scaledMode, speedup,
    efficiency: Math.round((speedup / n) * 100),
    ceiling: s > 0 ? Math.round(1 / s) : Infinity,
    serialShare: Math.round(serialShare * 100),
  }
}

const one = (x: number) => (Math.round(x * 10) / 10).toFixed(1)

/** The job's serial part runs on one core, then its parallel part is split across all of them. */
export function amdCycle(round: number, ctx: SimContext) {
  const a = amdParams(ctx.params)
  const o = amdOutcome(a)
  ctx.emit({ hops: ['job', 'splitter'], color: COLORS.miss, tag: `serial part, ${a.serial}%` })
  ctx.emit({ hops: ['splitter', 'cores'], color: COLORS.request, tag: o.scaledMode ? `${a.cores} x bigger work` : `${a.cores} pieces`, delay: 0.4 })
  ctx.emit({ hops: ['cores', 'result'], color: o.efficiency >= 50 ? COLORS.hit : COLORS.miss, tag: `${one(o.speedup)}x`, delay: 0.8 })
  if (round % 2 === 0) ctx.log('result', `${o.scaledMode ? 'scaled' : 'fixed'} size, ${a.cores} cores, ${a.serial}% serial: speedup ${one(o.speedup)}x, efficiency ${o.efficiency}%`, o.efficiency >= 50 ? 'ok' : 'warn')
  return 2.4
}

export function amdStats(ctx: SimContext): Stat[] {
  const a = amdParams(ctx.params)
  const o = amdOutcome(a)
  return [
    { node: 'result', label: 'Speedup', value: one(o.speedup), num: Math.round(o.speedup * 10) / 10 },
    { node: 'cores', label: 'Efficiency', value: `${o.efficiency}%`, num: o.efficiency, tone: o.efficiency >= 50 ? 'good' : 'bad' },
    { node: 'splitter', label: 'Fixed-size ceiling', value: Number.isFinite(o.ceiling) ? String(o.ceiling) : 'none', num: Number.isFinite(o.ceiling) ? o.ceiling : 0 },
    { node: 'job', label: 'Run time on serial work', value: `${o.serialShare}%`, num: o.serialShare },
    { node: 'cores', label: 'Cores', value: String(a.cores), num: a.cores },
  ]
}

export function amdConfig(ctx: SimContext): ConfigFile[] {
  const a = amdParams(ctx.params)
  const o = amdOutcome(a)
  return [
    { node: 'result', path: 'speedup', text: `fixed size (Amdahl): 1 / (${o.s} + ${one((1 - o.s) * 100)}% / ${a.cores}) = ${one(o.fixed)}x\nscaled size (Gustafson): ${a.cores} + (1 - ${a.cores}) x ${o.s} = ${one(o.scaled)}x` },
    { node: 'splitter', path: 'ceiling', text: `fixed size can never beat 1 / s = ${Number.isFinite(o.ceiling) ? o.ceiling : 'no limit'}x\nhowever many cores are added` },
  ]
}

export const amdahlScenario = cycledScenario({ cycle: amdCycle, stats: amdStats, config: amdConfig })
