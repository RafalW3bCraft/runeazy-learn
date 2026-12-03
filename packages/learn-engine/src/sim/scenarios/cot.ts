import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Prompting: the same model, two ways of asking ──
//
// Wei et al. (Google, 2022) gave PaLM eight worked examples before each GSM8K maths word problem, either as plain
// question-answer pairs (standard few-shot prompting) or with the reasoning written out (chain of thought), and
// decoded greedily. Solve rates on the 1,319 GSM8K test problems are from the paper's Table 2: 8B 4.9% / 4.1%,
// 62B 9.6% / 29.9%, 540B 17.9% / 56.9%. Chain of thought helps only at large scale; at 8B it slightly hurts.

export const SOLVED: Record<string, { standard: number; cot: number; label: string }> = {
  '8b': { standard: 4.9, cot: 4.1, label: 'PaLM 8B' },
  '62b': { standard: 9.6, cot: 29.9, label: 'PaLM 62B' },
  '540b': { standard: 17.9, cot: 56.9, label: 'PaLM 540B' },
}
export const PROBLEMS = 1319
export const EXEMPLARS = 8
export interface CotSetup { model: string; prompt: string }

export function cotParams(params: Params): CotSetup {
  return { model: String(p(params, 'model', '540b')), prompt: String(p(params, 'prompt', 'standard')) }
}

export function cotOutcome(s: CotSetup) {
  const m = SOLVED[s.model] ?? SOLVED['540b']
  const cot = s.prompt === 'cot'
  const rate = cot ? m.cot : m.standard
  const solved = Math.round((rate / 100) * PROBLEMS)
  const other = Math.round(((cot ? m.standard : m.cot) / 100) * PROBLEMS)
  const gain = Math.round((m.cot / 100) * PROBLEMS) - Math.round((m.standard / 100) * PROBLEMS)
  return { m, cot, rate, solved, other, gain, params: parseInt(s.model, 10) }
}

/** Eight worked examples and a new problem go in; the model writes an answer, with or without its reasoning. */
export function cotCycle(round: number, ctx: SimContext) {
  const s = cotParams(ctx.params)
  const o = cotOutcome(s)
  ctx.emit({ hops: ['examples', 'model'], color: COLORS.request, tag: o.cot ? '8 worked examples' : '8 question-answer pairs' })
  ctx.emit({ hops: ['model', 'reasoning'], color: COLORS.sync, tag: o.cot ? 'step by step' : 'answer only', delay: 0.4 })
  // a deterministic sequence of problems, solved at the published rate
  const right = ((round * 0.6180339887) % 1) < o.rate / 100
  ctx.emit({ hops: ['reasoning', 'grader'], color: right ? COLORS.hit : COLORS.error, tag: right ? 'correct' : 'wrong', delay: 0.8 })
  if (round % 2 === 0) ctx.log('grader', `${o.m.label}, ${o.cot ? 'chain of thought' : 'standard prompt'}: ${o.solved} of ${PROBLEMS.toLocaleString('en-GB')} problems solved`, o.rate < 20 ? 'warn' : 'ok')
  return 2.4
}

export function cotStats(ctx: SimContext): Stat[] {
  const s = cotParams(ctx.params)
  const o = cotOutcome(s)
  return [
    { node: 'grader', label: 'Problems solved', value: String(o.solved), num: o.solved, tone: o.rate >= 50 ? 'good' : o.rate < 20 ? 'bad' : undefined },
    { node: 'grader', label: 'Solve rate', value: `${Math.round(o.rate)}%`, num: Math.round(o.rate) },
    { node: 'reasoning', label: 'Gain from chain of thought', value: `${o.gain > 0 ? '+' : ''}${o.gain}`, num: o.gain, tone: o.gain > 0 ? 'good' : 'bad' },
    { node: 'examples', label: 'Examples in the prompt', value: String(EXEMPLARS), num: EXEMPLARS },
    { node: 'model', label: 'Parameters (billions)', value: String(o.params), num: o.params },
  ]
}

export function cotConfig(ctx: SimContext): ConfigFile[] {
  const s = cotParams(ctx.params)
  const o = cotOutcome(s)
  const shot = o.cot
    ? 'Q: Roger has 5 tennis balls. He buys 2 more cans of tennis balls.\nEach can has 3 tennis balls. How many tennis balls does he have now?\nA: Roger started with 5 balls. 2 cans of 3 tennis balls each is 6\ntennis balls. 5 + 6 = 11. The answer is 11.'
    : 'Q: Roger has 5 tennis balls. He buys 2 more cans of tennis balls.\nEach can has 3 tennis balls. How many tennis balls does he have now?\nA: The answer is 11.'
  return [
    { node: 'examples', path: 'prompt (1 of 8 examples)', text: shot },
    { node: 'grader', path: 'GSM8K', text: `${o.m.label}, greedy decoding\nstandard: ${o.m.standard}%   chain of thought: ${o.m.cot}%\nof ${PROBLEMS.toLocaleString('en-GB')} test problems (Wei et al., 2022, Table 2)` },
  ]
}
