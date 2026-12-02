import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── The KV cache: bytes per token, and how many requests a GPU's cache memory holds ──
//
// The arithmetic of the cache is exact: every layer keeps a key and a value vector for every kv head of every token,
// so bytes per token = 2 x layers x kv heads x head dim x bytes per number. The model shape is Mistral 7B's (32
// layers, 32 query heads, head dim 128, 8 kv heads), with the kv heads changeable to show multi-head and multi-query
// attention. The request lengths are an illustrative mix, not a measured trace. Two ways to hand out memory: reserve
// a contiguous region for the longest allowed sequence at admission, or allocate 16-token blocks as tokens arrive.

export const LAYERS = 32
export const HEAD_DIM = 128
export const QUERY_HEADS = 32
export const BLOCK_TOKENS = 16
/** Prompt plus output tokens of a stream of requests, cycled. Mean 676 tokens; none longer than 2,000. */
export const LENGTHS = [310, 820, 150, 1500, 540, 260, 980, 410, 700, 190, 1240, 360, 610, 90, 470, 2000]
const GIB = 1024 ** 3
const KIB = 1024

export type Allocation = 'reserve' | 'paged'
export interface KvSetup { kvHeads: number; bytes: number; allocation: Allocation; maxLen: number; memoryGiB: number }

export const bytesPerToken = (kvHeads: number, bytes: number) => 2 * LAYERS * kvHeads * HEAD_DIM * bytes
/** Tokens of memory a request holds at its full length. */
export const tokensHeld = (len: number, s: Pick<KvSetup, 'allocation' | 'maxLen'>) =>
  s.allocation === 'reserve' ? s.maxLen : Math.ceil(len / BLOCK_TOKENS) * BLOCK_TOKENS

export function kvParams(params: Params): KvSetup {
  return {
    kvHeads: Number(p(params, 'kvHeads', 8)),
    bytes: Number(p(params, 'bytes', 2)),
    allocation: p(params, 'allocation', 'reserve') as Allocation,
    maxLen: Number(p(params, 'maxLen', 2048)),
    memoryGiB: Number(p(params, 'memory', 20)),
  }
}

/** Admit requests in arrival order, each at its full length, until the next one does not fit. */
export function fill(setup: KvSetup) {
  const perToken = bytesPerToken(setup.kvHeads, setup.bytes)
  const budget = setup.memoryGiB * GIB
  const admitted: { id: number; len: number; held: number }[] = []
  let used = 0
  for (let id = 0; id < 10_000; id++) {
    const len = LENGTHS[id % LENGTHS.length]
    const held = tokensHeld(len, setup) * perToken
    if (used + held > budget) break
    admitted.push({ id, len, held })
    used += held
  }
  const stored = admitted.reduce((a, r) => a + r.len * perToken, 0)
  const meanLen = LENGTHS.reduce((a, b) => a + b, 0) / LENGTHS.length
  return {
    perToken,
    admitted,
    fit: admitted.length,
    usedBytes: used,
    storedBytes: stored,
    /** Share of the memory handed out that holds real keys and values. */
    usefulPct: used ? Math.round((stored / used) * 1000) / 10 : 0,
    wastedGiB: Math.round(((used - stored) / GIB) * 100) / 100,
    /** One decode step reads the whole cache of every running request: the bytes that dominate decode time. */
    readPerStepGiB: Math.round((stored / GIB) * 100) / 100,
    meanRequestMiB: Math.round((meanLen * perToken) / KIB / KIB),
    longestMiB: Math.round((setup.maxLen * perToken) / KIB / KIB),
  }
}

const runs = new Map<string, ReturnType<typeof fill>>()
function run(params: Params) {
  const setup = kvParams(params), key = JSON.stringify(setup)
  if (!runs.has(key)) runs.set(key, fill(setup))
  return { setup, r: runs.get(key)! }
}

const size = (bytes: number) => (bytes >= GIB ? `${(bytes / GIB).toFixed(2)} GiB` : bytes >= KIB * KIB ? `${(bytes / KIB / KIB).toFixed(0)} MiB` : `${(bytes / KIB).toFixed(0)} KiB`)

/**
 * One request a cycle: it arrives, the scheduler asks the cache for memory (its reservation, or blocks as it grows),
 * and the GPU's next decode step reads every cached key and value. When the cache is full the request waits.
 */
export function kvCycle(round: number, ctx: SimContext) {
  const { setup, r } = run(ctx.params)
  const i = round % (r.fit + 1)
  if (i === r.fit) {
    const next = LENGTHS[r.fit % LENGTHS.length]
    ctx.emit({ hops: ['clients', 'scheduler', 'kv'], color: COLORS.request, tag: `req ${r.fit + 1}`, dropAt: 2, dropTag: 'cache full: waits' })
    ctx.log('scheduler', `request ${r.fit + 1} (${next} tokens) needs ${size(tokensHeld(next, setup) * r.perToken)}; ${size(setup.memoryGiB * GIB - r.usedBytes)} is free: it waits for a request to finish`, 'warn')
    ctx.emit({ hops: ['gpu', 'kv'], color: COLORS.sync, tag: `read ${r.readPerStepGiB} GiB`, delay: 0.8, back: true, backColor: COLORS.sync })
    ctx.log('gpu', `each decode step reads the keys and values of all ${r.fit} running requests: ${r.readPerStepGiB} GiB`, 'info')
    return 3
  }
  const req = r.admitted[i]
  const held = req.held
  ctx.emit({ hops: ['clients', 'scheduler'], color: COLORS.request, tag: `req ${req.id + 1}: ${req.len} tok` })
  ctx.emit({ hops: ['scheduler', 'kv'], color: COLORS.write, tag: setup.allocation === 'reserve' ? `reserve ${setup.maxLen} tok` : `${Math.ceil(req.len / BLOCK_TOKENS)} blocks`, delay: 0.6 })
  ctx.emit({ hops: ['gpu', 'kv'], color: COLORS.sync, tag: 'append K, V', delay: 1.4, back: true, backColor: COLORS.sync })
  ctx.emit({ hops: ['gpu', 'scheduler', 'clients'], color: COLORS.hit, tag: 'tokens', reply: true, delay: 2 })
  const unused = held - req.len * r.perToken
  ctx.log('kv', `req ${req.id + 1}: ${req.len} tokens x ${size(r.perToken)} = ${size(req.len * r.perToken)} stored in ${size(held)}${unused > 0 ? ` (${size(unused)} unused)` : ''}`, unused > held / 2 ? 'warn' : 'ok')
  return 2.4
}

export function kvStats(ctx: SimContext): Stat[] {
  const { setup, r } = run(ctx.params)
  return [
    { node: 'kv', label: 'Per token', value: size(r.perToken), num: r.perToken / KIB },
    { node: 'kv', label: 'Mean request', value: `${r.meanRequestMiB} MiB`, num: r.meanRequestMiB },
    { node: 'scheduler', label: 'Requests that fit', value: String(r.fit), num: r.fit },
    { node: 'kv', label: 'Memory holding K, V', value: `${r.usefulPct}%`, num: r.usefulPct, tone: r.usefulPct >= 90 ? 'good' : 'bad' },
    { node: 'kv', label: 'Memory wasted', value: `${r.wastedGiB} GiB`, num: r.wastedGiB, tone: r.wastedGiB > 1 ? 'bad' : 'good' },
    { node: 'gpu', label: 'Read per decode step', value: `${r.readPerStepGiB} GiB`, num: r.readPerStepGiB },
    { node: 'kv', label: 'Longest allowed', value: `${r.longestMiB} MiB`, num: r.longestMiB, ...(setup.allocation === 'reserve' ? {} : { tone: 'neutral' as const }) },
  ]
}

export function kvConfig(ctx: SimContext): ConfigFile[] {
  const { setup, r } = run(ctx.params)
  const attention = setup.kvHeads === QUERY_HEADS ? 'multi-head' : setup.kvHeads === 1 ? 'multi-query' : 'grouped-query'
  return [
    { node: 'kv', path: 'cache size per token', text: `model: ${LAYERS} layers, ${QUERY_HEADS} query heads, ${setup.kvHeads} kv heads (${attention}), head dim ${HEAD_DIM}\nprecision: ${setup.bytes === 2 ? 'fp16' : 'fp8'} (${setup.bytes} byte${setup.bytes === 1 ? '' : 's'})\nbytes per token = 2 x ${LAYERS} x ${setup.kvHeads} x ${HEAD_DIM} x ${setup.bytes} = ${r.perToken.toLocaleString('en-GB')} (${size(r.perToken)})` },
    { node: 'scheduler', path: 'allocation', text: `${setup.allocation === 'reserve' ? `reserve ${setup.maxLen} tokens per request at admission (${size(setup.maxLen * r.perToken)})` : `blocks of ${BLOCK_TOKENS} tokens, allocated as tokens arrive`}\ncache memory: ${setup.memoryGiB} GiB\nrequests admitted: ${r.fit}\nmemory handed out: ${size(r.usedBytes)}, holding K, V: ${size(r.storedBytes)} (${r.usefulPct}%)` },
    { node: 'clients', path: 'request lengths (prompt + output, cycled)', text: LENGTHS.join(', ') },
  ]
}
