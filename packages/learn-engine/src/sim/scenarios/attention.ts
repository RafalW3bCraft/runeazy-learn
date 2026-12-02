import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, SPEED, p } from '../types'

// ── Transformers and attention: one head of scaled dot-product attention over four tokens ──
//
// softmax(Q Kᵀ / √d_k) V, with every number small enough to check by hand. Q, K and V are given directly; in a
// model they come from multiplying each token's embedding by three learned matrices. d_k = 4, so √d_k = 2.

export const TOKENS = ['The', 'cat', 'sat', 'down']
export const D_K = 4
export const Q = [[2, 0, 0, 0], [2, 2, 0, 0], [0, 4, 2, 0], [0, 2, 2, 2]]
export const K = [[1, 0, 0, 0], [0, 2, 0, 0], [0, 0, 2, 0], [0, 0, 0, 2]]
export const V = [[1, 0], [0, 1], [1, 1], [2, 0]]

const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0)

export interface AttentionRow {
  /** q · k for each key. */
  raw: number[]
  /** raw / √d_k when scaling is on. */
  scaled: number[]
  /** Keys the mask hides from this query (a later position, when the mask is on). */
  masked: boolean[]
  /** Softmax over the visible scores; 0 for masked keys. Sums to 1. */
  weights: number[]
  /** Σ weight · v. */
  output: number[]
}

/** One query's row of attention: scores, scaling, causal mask, softmax and the weighted sum of values. */
export function attentionRow(query: number, causal: boolean, scale: boolean): AttentionRow {
  const raw = K.map((k) => dot(Q[query], k))
  const scaled = raw.map((r) => (scale ? r / Math.sqrt(D_K) : r))
  const masked = TOKENS.map((_, key) => causal && key > query)
  // Subtract the largest visible score before exp, as real implementations do, so exp never overflows.
  const top = Math.max(...scaled.filter((_, key) => !masked[key]))
  const exps = scaled.map((s, key) => (masked[key] ? 0 : Math.exp(s - top)))
  const total = exps.reduce((a, b) => a + b, 0)
  const weights = exps.map((e) => e / total)
  const output = V[0].map((_, d) => weights.reduce((sum, w, key) => sum + w * V[key][d], 0))
  return { raw, scaled, masked, weights, output }
}

/** Every query's row: the full attention matrix for one head. */
export function attentionMatrix(causal: boolean, scale: boolean) {
  return TOKENS.map((_, query) => attentionRow(query, causal, scale))
}

/** A dense score matrix holds one score per (query, key) pair: n² per head, per layer. */
export const scoreCells = (n: number, heads = 1) => n * n * heads

export function attentionParams(params: Params) {
  return {
    query: Number(p(params, 'query', '2')),
    causal: String(p(params, 'mask', '1')) === '1',
    scale: String(p(params, 'scale', '1')) === '1',
    n: Number(p(params, 'n', 1024)),
  }
}

const pct = (w: number) => Math.round(w * 1000) / 10
const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2))
const node = (key: number) => `t${key}`

function leg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((n) => n.id === from)?.pos, b = ctx.scene.nodes.find((n) => n.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}

/**
 * One cycle computes the chosen query's row in the order the formula does it: the query and every key meet at the
 * score step (a masked key is refused there), the scores go through softmax, and each visible value travels to the
 * output with its weight.
 */
export function attentionCycle(_round: number, ctx: SimContext) {
  const { query, causal, scale } = attentionParams(ctx.params)
  const row = attentionRow(query, causal, scale)
  const name = TOKENS[query]
  const toScores = Math.max(...TOKENS.map((_, key) => leg(ctx, node(key), 'scores')))
  ctx.emit({ hops: [node(query), 'scores'], color: COLORS.request, tag: `q(${name})` })
  TOKENS.forEach((token, key) => {
    if (row.masked[key]) {
      ctx.emit({ hops: [node(key), 'scores'], color: COLORS.error, tag: `k(${token})`, dropAt: 1, dropTag: 'masked', delay: 0.3 })
      return
    }
    ctx.emit({ hops: [node(key), 'scores'], color: COLORS.sync, tag: `k(${token}) ${fmt(row.scaled[key])}`, delay: 0.3 })
  })
  ctx.log('scores', TOKENS.map((token, key) => row.masked[key] ? `${token}: masked (-inf)` : `${token}: q·k = ${row.raw[key]}${scale ? ` / 2 = ${fmt(row.scaled[key])}` : ''}`).join(' | '), 'info')
  const toSoftmax = toScores + 0.3 + leg(ctx, 'scores', 'softmax')
  ctx.emit({ hops: ['scores', 'softmax'], color: COLORS.request, tag: scale ? 'scores / 2' : 'raw scores', delay: toScores + 0.3 })
  ctx.log('softmax', TOKENS.map((token, key) => `${token} ${row.masked[key] ? '0 (masked)' : row.weights[key].toFixed(3)}`).join(', '), 'info')
  TOKENS.forEach((token, key) => {
    if (row.masked[key] || row.weights[key] < 0.005) return
    ctx.emit({ hops: [node(key), 'scores', 'softmax', 'out'], color: COLORS.hit, tag: `${row.weights[key].toFixed(2)}·v(${token})`, delay: toSoftmax + 0.4 + key * 0.25 })
  })
  ctx.log('out', `output(${name}) = [${row.output.map((x) => x.toFixed(2)).join(', ')}]`, 'ok')
  return 5.5
}

export function attentionStats(ctx: SimContext): Stat[] {
  const { query, causal, scale, n } = attentionParams(ctx.params)
  const row = attentionRow(query, causal, scale)
  const top = row.weights.indexOf(Math.max(...row.weights))
  return [
    { node: 'scores', label: 'Largest score', value: fmt(Math.max(...row.scaled.filter((_, k) => !row.masked[k]))), num: Math.max(...row.scaled.filter((_, k) => !row.masked[k])) },
    { node: 'scores', label: 'Masked keys', value: String(row.masked.filter(Boolean).length), num: row.masked.filter(Boolean).length },
    { node: 'softmax', label: 'Weight on cat', value: `${pct(row.weights[1])}%`, num: pct(row.weights[1]) },
    { node: 'softmax', label: 'Most attention', value: `${TOKENS[top]} ${pct(row.weights[top])}%`, num: pct(row.weights[top]) },
    { node: 'out', label: 'Output 1', value: row.output[0].toFixed(2), num: Math.round(row.output[0] * 100) / 100 },
    { node: 'out', label: 'Output 2', value: row.output[1].toFixed(2), num: Math.round(row.output[1] * 100) / 100 },
    { node: 'scores', label: 'Score cells per head', value: scoreCells(n).toLocaleString('en-US'), num: scoreCells(n) },
  ]
}

export function attentionConfig(ctx: SimContext): ConfigFile[] {
  const { causal, scale, n } = attentionParams(ctx.params)
  const m = attentionMatrix(causal, scale)
  const pad = (s: string) => s.padStart(7)
  const head = `query \\ key${TOKENS.map(pad).join('')}`
  const table = (cell: (r: AttentionRow, key: number) => string) => [head, ...m.map((r, q) => `${TOKENS[q].padEnd(11)}${TOKENS.map((_, key) => pad(cell(r, key))).join('')}`)].join('\n')
  return [
    { node: 'scores', path: `scores${scale ? ' / sqrt(4)' : ''}${causal ? ', causal mask' : ''}`, text: table((r, key) => (r.masked[key] ? '-inf' : fmt(r.scaled[key]))) },
    { node: 'softmax', path: 'attention weights (each row sums to 1)', text: table((r, key) => r.weights[key].toFixed(3)) },
    { node: 'out', path: 'Q, K, V (d_k = 4, d_v = 2)', text: TOKENS.map((t, i) => `${t.padEnd(5)} q=[${Q[i].join(',')}]  k=[${K[i].join(',')}]  v=[${V[i].join(',')}]`).join('\n') },
    { node: 'scores', path: 'dense score matrix size', text: `n = ${n} tokens\nscores per head per layer = n x n = ${scoreCells(n).toLocaleString('en-US')}\n8 heads: ${scoreCells(n, 8).toLocaleString('en-US')}` },
  ]
}
