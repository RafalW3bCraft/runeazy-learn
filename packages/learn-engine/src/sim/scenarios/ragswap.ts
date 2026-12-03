import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Retrieval-augmented generation: answers come from the index you give it ──
//
// Lewis et al. (Facebook AI, 2020) built RAG from a retriever (DPR) over a Wikipedia index of 100-word passages and
// a generator (BART-large). To show its knowledge lives in the index, they asked "Who is {position}?" about 82 world
// leaders who changed between December 2016 and December 2018, with an index built from each dump. Results from the
// paper: 70% correct with the 2016 index for 2016 leaders, 68% with the 2018 index for 2018 leaders, 12% with the
// 2018 index for 2016 leaders, 4% with the 2016 index for 2018 leaders. The model's weights are the same throughout.

export const CORRECT: Record<string, number> = { '2016|2016': 70, '2018|2018': 68, '2018|2016': 12, '2016|2018': 4 }
export const LEADERS = 82
export interface RagSetup { index: string; leaders: string }

export function ragParams(params: Params): RagSetup {
  return { index: String(p(params, 'index', '2018')), leaders: String(p(params, 'leaders', '2018')) }
}

export function ragOutcome(s: RagSetup) {
  const pct = CORRECT[`${s.index}|${s.leaders}`] ?? CORRECT['2018|2018']
  const match = s.index === s.leaders
  return { pct, match, answered: Math.round((pct / 100) * LEADERS) }
}

/** The question is embedded, passages come back from the index, and the generator answers from them. */
export function ragCycle(round: number, ctx: SimContext) {
  const s = ragParams(ctx.params)
  const o = ragOutcome(s)
  ctx.emit({ hops: ['question', 'retriever'], color: COLORS.request, tag: 'Who is the President of Peru?' })
  ctx.emit({ hops: ['index', 'retriever'], color: o.match ? COLORS.hit : COLORS.miss, tag: `passages, ${s.index} dump`, delay: 0.4 })
  const right = ((round * 0.6180339887) % 1) < o.pct / 100
  ctx.emit({ hops: ['retriever', 'generator'], color: right ? COLORS.hit : COLORS.error, tag: right ? `the ${s.leaders} leader` : 'an out-of-date name', delay: 0.8 })
  if (round % 2 === 0) ctx.log('generator', `${s.index} index, ${s.leaders} leaders: ${o.pct}% correct${o.match ? '' : ': the index is from the wrong year'}`, o.match ? 'ok' : 'warn')
  return 2.4
}

export function ragStats(ctx: SimContext): Stat[] {
  const s = ragParams(ctx.params)
  const o = ragOutcome(s)
  return [
    { node: 'generator', label: 'Answered correctly', value: `${o.pct}%`, num: o.pct, tone: o.match ? 'good' : 'bad' },
    { node: 'generator', label: 'Leaders right of 82', value: String(o.answered), num: o.answered },
    { node: 'index', label: 'Index matches the year', value: o.match ? 'yes' : 'no', num: o.match ? 1 : 0, tone: o.match ? 'good' : 'bad', ...(o.match ? {} : { failure: `a ${s.index} index cannot name ${s.leaders} leaders` }) },
    { node: 'generator', label: 'Weights retrained', value: 'none', num: 0 },
  ]
}

export function ragConfig(ctx: SimContext): ConfigFile[] {
  const s = ragParams(ctx.params)
  const o = ragOutcome(s)
  return [
    { node: 'index', path: 'index', text: `Wikipedia, December ${s.index} dump\nsplit into 100-word passages, embedded by the document encoder` },
    { node: 'generator', path: 'result', text: `"Who is {position}?" for ${LEADERS} leaders of ${s.leaders}\n${o.pct}% correct (Lewis et al., 2020)\nsame model weights with either index` },
  ]
}
