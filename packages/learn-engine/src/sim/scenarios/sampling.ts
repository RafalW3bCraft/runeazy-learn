import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Large language models: predicting the next token, and choosing one ──
//
// After the prompt "The capital of France is", a language model outputs a score (logit) for every token in its
// vocabulary. The eight scores here are illustrative, not taken from a real model. Softmax at temperature T turns
// scores into probabilities: p = exp(logit / T) / sum. Low temperature sharpens the distribution towards the top
// token; high temperature flattens it. Top-p (nucleus) sampling keeps only the most likely tokens whose
// probabilities add up to p, and renormalises. The model then samples one token, appends it, and repeats.

export const LOGITS: [string, number][] = [
  [' Paris', 9.0], [' a', 5.5], [' the', 5.2], [' located', 4.8], [' known', 4.4], [' Lyon', 3.2], [' not', 2.5], [' Berlin', 1.5],
]
export const WRONG = new Set([' Lyon', ' Berlin'])
export interface SampSetup { temp: number; topP: number }

export function sampParams(params: Params): SampSetup {
  return { temp: Number(p(params, 'temp', 1)), topP: Number(p(params, 'topP', 1)) }
}

export function sampOutcome(s: SampSetup) {
  const z = LOGITS.map(([, l]) => Math.exp(l / s.temp))
  const sum = z.reduce((a, b) => a + b, 0)
  let probs = LOGITS.map(([t], i) => ({ t, p: z[i] / sum }))
  probs.sort((a, b) => b.p - a.p)
  let kept = probs
  if (s.topP < 1) {
    let acc = 0
    kept = []
    for (const x of probs) { kept.push(x); acc += x.p; if (acc >= s.topP) break }
    const ks = kept.reduce((a, x) => a + x.p, 0)
    kept = kept.map((x) => ({ t: x.t, p: x.p / ks }))
  }
  const pParis = kept.find((x) => x.t === ' Paris')?.p ?? 0
  const pWrong = kept.filter((x) => WRONG.has(x.t)).reduce((a, x) => a + x.p, 0)
  const entropy = -kept.reduce((a, x) => a + (x.p > 0 ? x.p * Math.log2(x.p) : 0), 0)
  return {
    probs, kept,
    pParisPct: Math.round(pParis * 100),
    wrongPer1000: Math.round(pWrong * 10000) / 10,
    candidates: kept.filter((x) => x.p >= 0.01).length,
    keptCount: kept.length,
    entropy: Math.max(0, Math.round(entropy * 100) / 100),
    top: kept[0].t.trim(),
  }
}

/** The prompt goes in, scores come out, one token is sampled and appended. */
export function sampCycle(round: number, ctx: SimContext) {
  const s = sampParams(ctx.params)
  const o = sampOutcome(s)
  ctx.emit({ hops: ['prompt', 'model'], color: COLORS.request, tag: 'The capital of France is' })
  ctx.emit({ hops: ['model', 'sampler'], color: COLORS.sync, tag: `${o.keptCount} candidates`, delay: 0.4 })
  // a deterministic "draw" that follows the probabilities over rounds
  const u = ((round * 0.6180339887) % 1)
  let acc = 0, pick = o.kept[o.kept.length - 1].t
  for (const x of o.kept) { acc += x.p; if (u < acc) { pick = x.t; break } }
  ctx.emit({ hops: ['sampler', 'output'], color: WRONG.has(pick) ? COLORS.error : COLORS.hit, tag: `"${pick.trim()}"`, delay: 0.8 })
  ctx.log('sampler', `temperature ${s.temp}, top-p ${s.topP}: Paris ${o.pParisPct}%, a wrong city in ${o.wrongPer1000} answers per 1,000`, o.wrongPer1000 > 10 ? 'warn' : 'info')
  return 2.4
}

export function sampStats(ctx: SimContext): Stat[] {
  const s = sampParams(ctx.params)
  const o = sampOutcome(s)
  return [
    { node: 'sampler', label: 'Chance of " Paris"', value: `${o.pParisPct}%`, num: o.pParisPct },
    { node: 'output', label: 'Wrong cities per 1,000', value: String(o.wrongPer1000), num: o.wrongPer1000, tone: o.wrongPer1000 > 10 ? 'bad' : 'good' },
    { node: 'sampler', label: 'Tokens above 1%', value: String(o.candidates), num: o.candidates },
    { node: 'sampler', label: 'Tokens kept', value: String(o.keptCount), num: o.keptCount },
    { node: 'model', label: 'Entropy (bits)', value: String(o.entropy), num: o.entropy },
  ]
}

export function sampConfig(ctx: SimContext): ConfigFile[] {
  const s = sampParams(ctx.params)
  const o = sampOutcome(s)
  return [
    { node: 'sampler', path: 'distribution', text: `temperature ${s.temp}, top-p ${s.topP}\n` + o.kept.map((x) => `"${x.t.trim()}": ${(Math.round(x.p * 1000) / 10).toFixed(1)}%`).join('\n') },
    { node: 'model', path: 'scores', text: 'illustrative logits after "The capital of France is":\n' + LOGITS.map(([t, l]) => `"${t.trim()}" ${l}`).join(', ') },
  ]
}
