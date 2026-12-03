import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Embeddings: words as vectors, where direction carries meaning ──
//
// Ten words with hand-made four-number vectors, one number per illustrative feature: royalty, femaleness, being a
// place, and being a capital city. Real embeddings such as word2vec's are learned from text, have hundreds of
// dimensions, and their dimensions do not have names; these are built by hand so the arithmetic can be followed.
// Similarity is the cosine of the angle between two vectors. A query is a word or an arithmetic expression; the
// answer is the nearest vocabulary word, excluding the query's own words, as in word2vec's analogy tests.

export const WORDS: Record<string, number[]> = {
  king: [0.95, 0.05, 0.1, 0.0],
  queen: [0.95, 0.95, 0.1, 0.0],
  man: [0.05, 0.05, 0.05, 0.0],
  woman: [0.05, 0.95, 0.05, 0.0],
  prince: [0.75, 0.05, 0.05, 0.0],
  princess: [0.75, 0.95, 0.05, 0.0],
  paris: [0.0, 0.1, 0.9, 0.95],
  france: [0.0, 0.1, 0.9, 0.05],
  madrid: [0.0, 0.1, 0.9, 0.95],
  spain: [0.0, 0.1, 0.9, 0.05],
}
export const QUERIES: Record<string, { label: string; plus: string[]; minus: string[] }> = {
  queen: { label: 'queen', plus: ['queen'], minus: [] },
  royal: { label: 'king - man + woman', plus: ['king', 'woman'], minus: ['man'] },
  capital: { label: 'madrid - spain + france', plus: ['madrid', 'france'], minus: ['spain'] },
}
export interface EmbSetup { query: string; dims: number }

export function embParams(params: Params): EmbSetup {
  return { query: String(p(params, 'query', 'queen')), dims: Number(p(params, 'dims', 4)) }
}

const cos = (a: number[], b: number[]) => {
  const dot = a.reduce((s, x, i) => s + x * b[i], 0)
  const na = Math.hypot(...a), nb = Math.hypot(...b)
  return na && nb ? dot / (na * nb) : 0
}

export function embOutcome(s: EmbSetup) {
  const q = QUERIES[s.query] ?? QUERIES.queen
  const cut = (v: number[]) => v.slice(0, s.dims)
  const vec = Array(s.dims).fill(0)
  q.plus.forEach((w) => cut(WORDS[w]).forEach((x, i) => (vec[i] += x)))
  q.minus.forEach((w) => cut(WORDS[w]).forEach((x, i) => (vec[i] -= x)))
  const exclude = new Set(q.plus.length === 1 && !q.minus.length ? q.plus : [...q.plus, ...q.minus])
  const ranked = Object.keys(WORDS)
    .filter((w) => !exclude.has(w))
    .map((w) => ({ w, sim: cos(vec, cut(WORDS[w])) }))
    .sort((a, b) => b.sim - a.sim || a.w.localeCompare(b.w))
  const top = ranked[0], second = ranked[1]
  return {
    q, vec: vec.map((x) => Math.round(x * 100) / 100),
    nearest: top.w, sim: Math.round(top.sim * 1000) / 1000,
    second: second.w, simSecond: Math.round(second.sim * 1000) / 1000,
    gap: Math.round((top.sim - second.sim) * 1000) / 1000,
    tie: Math.abs(top.sim - second.sim) < 1e-9,
  }
}

/** The query becomes a vector; every word is compared with it by angle. */
export function embCycle(round: number, ctx: SimContext) {
  const s = embParams(ctx.params)
  const o = embOutcome(s)
  ctx.emit({ hops: ['query', 'space'], color: COLORS.request, tag: o.q.label })
  ctx.emit({ hops: ['space', 'nearest'], color: o.tie ? COLORS.miss : COLORS.hit, tag: `${o.nearest}: ${o.sim}`, delay: 0.5 })
  ctx.emit({ hops: ['space', 'others'], color: COLORS.sync, tag: `${o.second}: ${o.simSecond}`, delay: 0.7 })
  if (round % 2 === 0) ctx.log('space', o.tie ? `${o.nearest} and ${o.second} are tied: with ${s.dims} numbers the space cannot tell them apart` : `nearest to ${o.q.label}: ${o.nearest} (${o.sim}), then ${o.second} (${o.simSecond})`, o.tie ? 'warn' : 'ok')
  return 2.4
}

export function embStats(ctx: SimContext): Stat[] {
  const s = embParams(ctx.params)
  const o = embOutcome(s)
  return [
    { node: 'nearest', label: 'Nearest word', value: o.nearest, num: 0 },
    { node: 'nearest', label: 'Cosine similarity', value: String(o.sim), num: o.sim },
    { node: 'others', label: 'Runner-up', value: o.second, num: 0 },
    { node: 'others', label: 'Margin over runner-up', value: String(o.gap), num: o.gap, tone: o.gap < 0.01 ? 'bad' : 'good' },
    { node: 'space', label: 'Dimensions used', value: String(s.dims), num: s.dims },
  ]
}

export function embConfig(ctx: SimContext): ConfigFile[] {
  const s = embParams(ctx.params)
  const o = embOutcome(s)
  return [
    { node: 'space', path: 'query', text: `${o.q.label}\n= [${o.vec.join(', ')}] using ${s.dims} of 4 numbers\n(royalty, female, place, capital: hand-made, illustrative)` },
    { node: 'nearest', path: 'ranking', text: `1. ${o.nearest}: cosine ${o.sim}\n2. ${o.second}: cosine ${o.simSecond}${o.tie ? '\na tie: not enough dimensions to separate them' : ''}` },
  ]
}
