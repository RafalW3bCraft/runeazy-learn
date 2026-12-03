import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Quantisation: store numbers as small integers and a scale, and measure what is lost ──
//
// A fixed tensor of 8 rows of 64 values is quantised exactly as the papers write it. Absmax (symmetric) scaling
// maps the largest magnitude to the largest integer, q = round(x / S) with S = max|x| / qmax, and gives back S x q.
// Zero-point (asymmetric, affine) scaling maps the tensor's minimum to the smallest integer and its maximum to the
// largest: r = S (q - Z), as in Jacob et al. One scale may serve the whole tensor or each row of 64 values. The
// values are pseudo-random but fixed: weights are centred on zero, activations are the same values after a ReLU.
// An optional outlier of 20 in row 0 mirrors the large-magnitude features LLM.int8() found in big transformers.

export const ROWS = 8
export const GROUP = 64
/** The outlier's value: the values themselves have a standard deviation of about 1. */
export const OUTLIER = 20
const OUTLIER_AT = 5
/** The model whose weight memory the lesson quotes, as in the Hugging Face overview: 8 billion parameters. */
export const MODEL_PARAMS = 8e9

export type Scheme = 'absmax' | 'zeropoint'
export type Granularity = 'tensor' | 'row'
export type TensorKind = 'weights' | 'relu'
export interface QuantSetup { bits: number; scheme: Scheme; granularity: Granularity; outlier: boolean; kind: TensorKind }

export function quantParams(params: Params): QuantSetup {
  return {
    bits: Number(p(params, 'bits', 8)),
    scheme: p(params, 'scheme', 'absmax') as Scheme,
    granularity: p(params, 'granularity', 'tensor') as Granularity,
    outlier: p(params, 'outlier', 'off') === 'on',
    kind: p(params, 'kind', 'weights') as TensorKind,
  }
}

/** Fixed normal-looking values: a linear congruential generator and the Box-Muller transform, rounded to 3 places. */
function baseValues(): number[] {
  let seed = 20221110
  const next = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) + 0.5) / 4294967296
  const out: number[] = []
  while (out.length < ROWS * GROUP) {
    const u = next(), v = next(), r = Math.sqrt(-2 * Math.log(u))
    out.push(Math.round(r * Math.cos(2 * Math.PI * v) * 1000) / 1000, Math.round(r * Math.sin(2 * Math.PI * v) * 1000) / 1000)
  }
  return out.slice(0, ROWS * GROUP)
}
const BASE = baseValues()

export function tensorRows(s: Pick<QuantSetup, 'kind' | 'outlier'>): number[][] {
  const rows: number[][] = []
  for (let r = 0; r < ROWS; r++) {
    rows.push(BASE.slice(r * GROUP, (r + 1) * GROUP).map((x) => (s.kind === 'relu' ? Math.max(0, x) : x)))
  }
  if (s.outlier) rows[0][OUTLIER_AT] = OUTLIER
  return rows
}

export interface Group { scale: number; zero: number; lo: number; hi: number }

/** The scale (and zero point) for one group of values. */
export function groupScale(values: number[], s: Pick<QuantSetup, 'bits' | 'scheme'>): Group {
  if (s.scheme === 'absmax') {
    const qmax = 2 ** (s.bits - 1) - 1
    const m = Math.max(...values.map(Math.abs)) || 1
    return { scale: m / qmax, zero: 0, lo: -qmax, hi: qmax }
  }
  const levels = 2 ** s.bits - 1
  const min = Math.min(0, ...values), max = Math.max(0, ...values)
  const scale = (max - min) / levels || 1
  return { scale, zero: Math.round(-min / scale) || 0, lo: 0, hi: levels }
}
export const quantise = (x: number, g: Group) => Math.min(g.hi, Math.max(g.lo, Math.round(x / g.scale) + g.zero))
export const dequantise = (q: number, g: Group) => g.scale * (q - g.zero)

export function quantOutcome(s: QuantSetup) {
  const rows = tensorRows(s)
  const all = rows.flat()
  const whole = groupScale(all, s)
  const groups = rows.map((row) => (s.granularity === 'row' ? groupScale(row, s) : whole))
  let absErr = 0, absVal = 0, worst = 0, nonzero = 0, toZero = 0
  const codes = new Set<number>()
  const rowErr: number[] = []
  rows.forEach((row, r) => {
    let e = 0, v = 0
    row.forEach((x) => {
      const q = quantise(x, groups[r]), back = dequantise(q, groups[r]), err = Math.abs(x - back)
      codes.add(q); e += err; v += Math.abs(x); worst = Math.max(worst, err)
      if (x !== 0) { nonzero++; if (back === 0) toZero++ }
    })
    absErr += e; absVal += v; rowErr.push(v ? Math.round((e / v) * 1000) / 10 : 0)
  })
  const levels = 2 ** s.bits
  // Per row, a group of 64 weights carries a 2-byte fp16 scale, plus a 1-byte zero point for zero-point scaling.
  const perGroup = s.granularity === 'row' ? 2 + (s.scheme === 'zeropoint' ? 1 : 0) : 0
  const modelGB = (MODEL_PARAMS * s.bits) / 8 / 1e9 + ((MODEL_PARAMS / GROUP) * perGroup) / 1e9
  return {
    rows, groups,
    meanErrPct: Math.round((absErr / absVal) * 1000) / 10,
    worst: Math.round(worst * 1000) / 1000,
    toZeroPct: Math.round((toZero / nonzero) * 1000) / 10,
    codesPct: Math.round((codes.size / levels) * 1000) / 10,
    codesUsed: codes.size, levels,
    scales: s.granularity === 'row' ? ROWS : 1,
    rowErr,
    modelGB: Math.round(modelGB * 100) / 100,
    fp16GB: (MODEL_PARAMS * 2) / 1e9,
  }
}

const fmt = (x: number, d = 3) => x.toFixed(d)

/** One row a cycle: its scale is chosen, its values become integer codes, and the kernel turns codes back into numbers. */
export function quantCycle(round: number, ctx: SimContext) {
  const s = quantParams(ctx.params)
  const o = quantOutcome(s)
  const r = round % ROWS
  const g = o.groups[r]
  const kind = `int${s.bits}`
  ctx.emit({ hops: ['tensor', 'quantiser'], color: COLORS.request, tag: `row ${r}: 64 fp16 values` })
  ctx.emit({ hops: ['quantiser', 'codes'], color: COLORS.write, tag: `${kind} codes, S=${fmt(g.scale)}`, delay: 0.7 })
  const bad = o.rowErr[r] > 25
  ctx.emit({ hops: ['matmul', 'codes'], color: bad ? COLORS.miss : COLORS.sync, tag: 'read codes', delay: 1.4, back: true, backColor: bad ? COLORS.miss : COLORS.hit, backTag: 'S x (q - Z)' })
  ctx.log('quantiser', `row ${r}: scale ${fmt(g.scale, 4)}${s.scheme === 'zeropoint' ? `, zero point ${g.zero}` : ''}; codes ${g.lo} to ${g.hi}`, 'info')
  ctx.log('matmul', `row ${r}: values come back ${o.rowErr[r]}% off on average`, bad ? 'warn' : 'ok')
  if (s.outlier && r === 0) ctx.log('quantiser', `row 0 holds an outlier of ${OUTLIER}: ${s.granularity === 'tensor' ? 'it sets the scale for every row' : 'it sets the scale for row 0 only'}`, 'warn')
  return 2.4
}

export function quantStats(ctx: SimContext): Stat[] {
  const s = quantParams(ctx.params)
  const o = quantOutcome(s)
  return [
    { node: 'matmul', label: 'Mean error', value: `${o.meanErrPct}%`, num: o.meanErrPct, tone: o.meanErrPct > 10 ? 'bad' : 'good' },
    { node: 'matmul', label: 'Worst error', value: fmt(o.worst), num: o.worst },
    { node: 'codes', label: 'Rounded to zero', value: `${o.toZeroPct}%`, num: o.toZeroPct, tone: o.toZeroPct > 10 ? 'bad' : 'good' },
    { node: 'codes', label: 'Codes used', value: `${o.codesUsed} of ${o.levels}`, num: o.codesPct, tone: o.codesPct < 50 ? 'bad' : 'good' },
    { node: 'quantiser', label: 'Scales stored', value: String(o.scales), num: o.scales },
    { node: 'codes', label: 'Weights, 8B model', value: `${o.modelGB} GB`, num: o.modelGB },
  ]
}

export function quantConfig(ctx: SimContext): ConfigFile[] {
  const s = quantParams(ctx.params)
  const o = quantOutcome(s)
  const row0 = o.rows[0].slice(0, 8)
  const g0 = o.groups[0]
  const q0 = row0.map((x) => quantise(x, g0))
  const back0 = q0.map((q) => fmt(dequantise(q, g0), 2))
  return [
    { node: 'quantiser', path: 'scheme', text: `${s.scheme === 'absmax' ? 'absmax (symmetric): S = max|x| / ' + (2 ** (s.bits - 1) - 1) + ', q = round(x / S)' : 'zero point (affine): S = (max - min) / ' + (2 ** s.bits - 1) + ', Z = round(-min / S), q = round(x / S) + Z'}\nbits: ${s.bits}   codes: ${g0.lo} to ${g0.hi}\nscales: ${s.granularity === 'row' ? `one per row of ${GROUP} values (${ROWS})` : 'one for the whole tensor'}` },
    { node: 'codes', path: 'row 0, first 8 values', text: `x      ${row0.map((x) => fmt(x, 2)).join('  ')}\nq      ${q0.join('  ')}\nS(q-Z) ${back0.join('  ')}` },
    { node: 'matmul', path: 'error by row (% of mean |x|)', text: o.rowErr.map((e, r) => `row ${r}: ${e}%`).join('\n') },
  ]
}
