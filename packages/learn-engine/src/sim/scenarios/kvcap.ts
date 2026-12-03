import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── AI cost and capacity: how many requests fit on one GPU ──
//
// Kwon et al. (vLLM, 2023): OPT-13B on one NVIDIA A100 40GB keeps 26 GB of parameters and has 12 GB for the KV cache,
// 15.7K token slots at 800 KB a token. A request may run to 2,048 tokens. Systems that reserve the maximum length per
// request used only 20.4% to 38.2% of KV memory for actual tokens; vLLM's PagedAttention allocates 16-token blocks as
// needed and used 96.3%. Workloads: ShareGPT averages 161.31 input and 337.99 output tokens, Alpaca 19.31 and 58.45.
// This model fits requests of average length into the slots; the paper measured 2 to 4 times the throughput.

export const SLOTS = 15700
export const KV_KB = 800
export const MAX_LEN = 2048
export const BLOCK = 16
export const WORKLOADS: Record<string, { label: string; input: number; output: number }> = {
  sharegpt: { label: 'ShareGPT conversations', input: 161.31, output: 337.99 },
  alpaca: { label: 'Alpaca instructions', input: 19.31, output: 58.45 },
}
export interface CapSetup { memory: string; workload: string; load: number }

export function capParams(params: Params): CapSetup {
  return { memory: String(p(params, 'memory', 'reserve')), workload: String(p(params, 'workload', 'sharegpt')), load: Number(p(params, 'load', 1000)) }
}

export function capOutcome(s: CapSetup) {
  const w = WORKLOADS[s.workload] ?? WORKLOADS.sharegpt
  const tokens = w.input + w.output
  const paged = s.memory === 'paged'
  const held = paged ? Math.ceil(tokens / BLOCK) * BLOCK : MAX_LEN
  const perGpu = Math.floor(SLOTS / held)
  return {
    w, tokens: Math.round(tokens), held, perGpu, paged,
    gpus: Math.ceil(s.load / perGpu),
    used: Math.round((tokens / held) * 100),
    mbPerRequest: Math.round((held * KV_KB) / 1000),
  }
}

/** Requests arrive; each holds KV cache slots on a GPU; the GPUs needed follow from how many fit. */
export function capCycle(round: number, ctx: SimContext) {
  const s = capParams(ctx.params)
  const o = capOutcome(s)
  ctx.emit({ hops: ['requests', 'scheduler'], color: COLORS.request, tag: `${s.load.toLocaleString('en-GB')} at once` })
  ctx.emit({ hops: ['scheduler', 'gpu'], color: o.paged ? COLORS.hit : COLORS.miss, tag: o.paged ? `${o.held} slots each` : `${MAX_LEN} reserved each`, delay: 0.4 })
  ctx.emit({ hops: ['gpu', 'fleet'], color: COLORS.sync, tag: `${o.perGpu} per GPU`, delay: 0.8 })
  if (round % 2 === 0) ctx.log('gpu', `${o.paged ? 'paged' : 'reserved'} KV cache: ${o.perGpu} requests fit on one A100; ${o.used}% of the held memory stores real tokens`, o.used < 50 ? 'warn' : 'ok')
  return 2.4
}

export function capStats(ctx: SimContext): Stat[] {
  const s = capParams(ctx.params)
  const o = capOutcome(s)
  return [
    { node: 'fleet', label: 'GPUs needed', value: String(o.gpus), num: o.gpus, tone: o.paged ? 'good' : 'bad' },
    { node: 'gpu', label: 'Requests per GPU', value: String(o.perGpu), num: o.perGpu },
    { node: 'gpu', label: 'KV memory used', value: `${o.used}%`, num: o.used, tone: o.used < 50 ? 'bad' : 'good' },
    { node: 'scheduler', label: 'KV per request (MB)', value: String(o.mbPerRequest), num: o.mbPerRequest },
    { node: 'requests', label: 'Average tokens', value: String(o.tokens), num: o.tokens },
  ]
}

export function capConfig(ctx: SimContext): ConfigFile[] {
  const s = capParams(ctx.params)
  const o = capOutcome(s)
  return [
    { node: 'gpu', path: 'memory', text: `A100 40GB, OPT-13B: 26 GB parameters, 12 GB KV cache\n${SLOTS.toLocaleString('en-GB')} token slots at ${KV_KB} KB each\n${o.paged ? `paged: ${BLOCK}-token blocks, ${o.held} slots for ${o.tokens} tokens` : `reserved: ${MAX_LEN} slots per request for ${o.tokens} tokens`}` },
    { node: 'fleet', path: 'capacity', text: `${s.load.toLocaleString('en-GB')} concurrent requests / ${o.perGpu} per GPU = ${o.gpus} GPUs\nmemory-only estimate; vLLM measured 2-4x throughput (Kwon et al., 2023)` },
  ]
}
