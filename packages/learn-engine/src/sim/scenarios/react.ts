import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Agents and tool use: act, observe, and think between steps ──
//
// Yao et al. (Princeton and Google, 2023) prompted PaLM-540B to solve tasks by taking actions in an environment and
// reading the observations, either acting only (Act) or writing a thought before each action (ReAct). Success rates
// are from the paper: ALFWorld household games (134 unseen games; best of 6 prompts) Act 45%, ReAct 71%, the trained
// BUTLER agent 37%; WebShop shopping (500 test instructions) Act 30.1%, ReAct 40.0%, imitation learning 29.1%.

export const TASKS: Record<string, { label: string; n: number; act: number; react: number; trained: number; trainedLabel: string; actions: string }> = {
  alfworld: { label: 'ALFWorld', n: 134, act: 45, react: 71, trained: 37, trainedLabel: 'BUTLER', actions: 'go to, take, open, heat, put' },
  webshop: { label: 'WebShop', n: 500, act: 30.1, react: 40.0, trained: 29.1, trainedLabel: 'imitation learning', actions: 'search, click, buy' },
}
export interface ReactSetup { task: string; method: string }

export function reactParams(params: Params): ReactSetup {
  return { task: String(p(params, 'task', 'alfworld')), method: String(p(params, 'method', 'act')) }
}

export function reactOutcome(s: ReactSetup) {
  const t = TASKS[s.task] ?? TASKS.alfworld
  const thinks = s.method === 'react'
  const rate = thinks ? t.react : t.act
  return { t, thinks, rate, done: Math.round((rate / 100) * t.n), lead: Math.round((rate - t.trained) * 10) / 10 }
}

/** Task in, then a loop: (thought), action, observation; finally the result. */
export function reactCycle(round: number, ctx: SimContext) {
  const s = reactParams(ctx.params)
  const o = reactOutcome(s)
  ctx.emit({ hops: ['task', 'agent'], color: COLORS.request, tag: s.task === 'webshop' ? 'buy a product that fits' : 'put a clean mug on the desk' })
  const act = s.task === 'webshop' ? 'search[...]' : 'go to countertop 1'
  ctx.emit({ hops: ['agent', 'environment'], color: COLORS.request, tag: o.thinks ? `thought, then ${act}` : act, delay: 0.4 })
  ctx.emit({ hops: ['environment', 'agent'], color: COLORS.sync, tag: 'observation', delay: 0.8 })
  const ok = ((round * 0.6180339887) % 1) < o.rate / 100
  ctx.emit({ hops: ['agent', 'result'], color: ok ? COLORS.hit : COLORS.error, tag: ok ? 'task done' : 'stuck or wrong', delay: 1.1 })
  if (round % 2 === 0) ctx.log('agent', `${o.t.label}, ${o.thinks ? 'ReAct' : 'Act only'}: ${o.rate}% of ${o.t.n} tasks succeed`, o.thinks ? 'ok' : 'warn')
  return 2.6
}

export function reactStats(ctx: SimContext): Stat[] {
  const s = reactParams(ctx.params)
  const o = reactOutcome(s)
  return [
    { node: 'result', label: 'Tasks completed', value: String(o.done), num: o.done },
    { node: 'result', label: 'Success rate', value: `${Math.round(o.rate)}%`, num: Math.round(o.rate), tone: o.rate >= 50 ? 'good' : undefined },
    { node: 'result', label: 'Trained agent', value: `${Math.round(o.t.trained)}%`, num: Math.round(o.t.trained) },
    { node: 'agent', label: 'Writes thoughts', value: o.thinks ? 'yes' : 'no', num: o.thinks ? 1 : 0 },
    { node: 'task', label: 'Test tasks', value: String(o.t.n), num: o.t.n },
  ]
}

export function reactConfig(ctx: SimContext): ConfigFile[] {
  const s = reactParams(ctx.params)
  const o = reactOutcome(s)
  const trace = s.task === 'webshop'
    ? (o.thinks ? 'Thought: the item must be under $40 and in blue\nAction: search[blue water bottle]\nObservation: 10 results ...\nThought: the second result fits\nAction: click[item 2]' : 'Action: search[blue water bottle]\nObservation: 10 results ...\nAction: click[item 2]')
    : (o.thinks ? 'Thought: a mug is likely on a countertop or in a cabinet\nAction: go to countertop 1\nObservation: you see a mug 1 ...\nThought: now I need to clean it\nAction: take mug 1 from countertop 1' : 'Action: go to countertop 1\nObservation: you see a mug 1 ...\nAction: take mug 1 from countertop 1')
  return [
    { node: 'agent', path: 'trajectory (illustrative)', text: trace },
    { node: 'result', path: 'results', text: `${o.t.label}: Act ${o.t.act}%, ReAct ${o.t.react}%, ${o.t.trainedLabel} ${o.t.trained}%\non ${o.t.n} test tasks (Yao et al., 2023)` },
  ]
}
