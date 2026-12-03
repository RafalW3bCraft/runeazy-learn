import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Evaluating AI: one number hides a lot ──
//
// Hendrycks et al. (2021) built MMLU: 57 subjects of four-choice questions, 14,079 in the test set. Accuracies by
// broad discipline are from the paper's Table 1 (random guessing 25%; GPT-3 13B "Large" few-shot; GPT-3 175B
// "X-Large" few-shot; UnifiedQA). Expert-level accuracy is the paper's estimate, 89.8%. The 95% interval is the
// normal approximation 1.96 × √(p(1 − p) / n) for n questions sampled at random: a property of the sample size.

export const ACC: Record<string, Record<string, number>> = {
  random: { all: 25.0, humanities: 25.0, social: 25.0, stem: 25.0, other: 25.0 },
  gpt3_13b: { all: 26.0, humanities: 27.1, social: 25.6, stem: 24.3, other: 26.5 },
  gpt3_175b: { all: 43.9, humanities: 40.8, social: 50.4, stem: 36.7, other: 48.8 },
  unifiedqa: { all: 48.9, humanities: 45.6, social: 56.6, stem: 40.2, other: 54.6 },
}
export const LABELS: Record<string, string> = { random: 'Random guessing', gpt3_13b: 'GPT-3 13B', gpt3_175b: 'GPT-3 175B', unifiedqa: 'UnifiedQA' }
export const EXPERT = 89.8
export const CHANCE = 25
export interface MmluSetup { model: string; part: string; n: number }

export function mmluParams(params: Params): MmluSetup {
  return { model: String(p(params, 'model', 'gpt3_175b')), part: String(p(params, 'part', 'all')), n: Number(p(params, 'n', 14079)) }
}

export function mmluOutcome(s: MmluSetup) {
  const m = ACC[s.model] ?? ACC.gpt3_175b
  const acc = m[s.part] ?? m.all
  const q = acc / 100
  const ci = Math.round(1.96 * Math.sqrt((q * (1 - q)) / s.n) * 1000) / 10
  return {
    acc, ci,
    overChance: Math.round((acc - CHANCE) * 10) / 10,
    toExpert: Math.round((EXPERT - acc) * 10) / 10,
    correct: Math.round(q * s.n),
    label: LABELS[s.model] ?? LABELS.gpt3_175b,
  }
}

/** Questions go to the model; answers are graded; the score carries an interval. */
export function mmluCycle(round: number, ctx: SimContext) {
  const s = mmluParams(ctx.params)
  const o = mmluOutcome(s)
  ctx.emit({ hops: ['questions', 'model'], color: COLORS.request, tag: 'Q: ... (A) (B) (C) (D)' })
  const right = ((round * 0.6180339887) % 1) < o.acc / 100
  ctx.emit({ hops: ['model', 'grader'], color: right ? COLORS.hit : COLORS.error, tag: right ? 'right letter' : 'wrong letter', delay: 0.5 })
  ctx.emit({ hops: ['grader', 'report'], color: COLORS.sync, tag: `${o.acc}% ± ${o.ci}`, delay: 0.9 })
  if (round % 2 === 0) ctx.log('report', `${o.label}: ${o.acc}% ± ${o.ci} points on ${s.n.toLocaleString('en-GB')} questions`, o.ci > 5 ? 'warn' : 'info')
  return 2.4
}

export function mmluStats(ctx: SimContext): Stat[] {
  const s = mmluParams(ctx.params)
  const o = mmluOutcome(s)
  return [
    { node: 'report', label: 'Accuracy (%)', value: o.acc.toFixed(1), num: o.acc },
    { node: 'report', label: 'Interval, ± points', value: o.ci.toFixed(1), num: o.ci, tone: o.ci > 5 ? 'bad' : 'good' },
    { node: 'grader', label: 'Points above chance', value: o.overChance.toFixed(1), num: o.overChance, tone: o.overChance < 3 ? 'bad' : undefined },
    { node: 'grader', label: 'Points below expert', value: o.toExpert.toFixed(1), num: o.toExpert },
    { node: 'questions', label: 'Questions answered right', value: String(o.correct), num: o.correct },
  ]
}

export function mmluConfig(ctx: SimContext): ConfigFile[] {
  const s = mmluParams(ctx.params)
  const o = mmluOutcome(s)
  const m = ACC[s.model] ?? ACC.gpt3_175b
  return [
    { node: 'report', path: 'by discipline', text: `${o.label} (Hendrycks et al., 2021, Table 1)\nhumanities ${m.humanities}  social sciences ${m.social}\nSTEM ${m.stem}  other ${m.other}  average ${m.all}` },
    { node: 'grader', path: 'interval', text: `p = ${o.acc}%, n = ${s.n.toLocaleString('en-GB')}\n95% interval: ± 1.96 x sqrt(p(1 - p) / n) = ± ${o.ci} points` },
  ]
}
