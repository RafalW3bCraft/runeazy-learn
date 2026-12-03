import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Embedding pipelines: embed once, compare cheaply, re-embed when the model changes ──
//
// Reimers and Gurevych (2019): finding the most similar pair among n = 10,000 sentences with BERT, which reads both
// sentences together, takes n(n − 1)/2 = 49,995,000 inference computations, about 65 hours on a V100 GPU (so about
// 4.7 ms each). Sentence-BERT embeds each sentence once (2,042 sentences a second on a V100 with smart batching) and
// compares vectors by cosine similarity: about 5 seconds for 10,000. A pipeline must keep every vector from the same
// model version: vectors from different models cannot be compared, so a model upgrade means re-embedding everything.

export const BERT_SECONDS_PER_PAIR = (65 * 3600) / 49995000
export const SBERT_PER_SECOND = 2042
export interface PipeSetup { n: number; method: string; upgrade: string }

export function pipeParams(params: Params): PipeSetup {
  return { n: Number(p(params, 'n', 10000)), method: String(p(params, 'method', 'sbert')), upgrade: String(p(params, 'upgrade', 'none')) }
}

export function pipeOutcome(s: PipeSetup) {
  const pairs = (s.n * (s.n - 1)) / 2
  const cross = s.method === 'bert'
  const reembed = !cross && s.upgrade === 'all'
  const runs = cross ? pairs : s.n * (reembed ? 2 : 1)
  const seconds = cross ? pairs * BERT_SECONDS_PER_PAIR : runs / SBERT_PER_SECOND
  const comparable = cross || s.upgrade !== 'new'
  return { pairs, cross, runs, seconds, comparable, stored: cross ? 0 : s.n, reembed }
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-GB')
const secs = (x: number) => (x >= 100 ? fmt(x) : String(Math.round(x * 10) / 10))
const human = (x: number) => (x >= 86400 ? `${fmt(x / 86400)} days` : x >= 3600 ? `${Math.round(x / 360) / 10} hours` : x >= 60 ? `${Math.round(x / 6) / 10} minutes` : `${Math.round(x * 10) / 10} seconds`)

/** Sentences flow through the encoder into the index; a search compares vectors. */
export function pipeCycle(round: number, ctx: SimContext) {
  const s = pipeParams(ctx.params)
  const o = pipeOutcome(s)
  ctx.emit({ hops: ['source', 'encoder'], color: COLORS.request, tag: o.cross ? 'every pair of sentences' : 'each sentence once' })
  ctx.emit({ hops: ['encoder', 'index'], color: o.cross ? COLORS.miss : o.comparable ? COLORS.hit : COLORS.error, tag: o.cross ? 'nothing stored' : o.comparable ? (o.reembed ? 'all vectors, v2' : 'vectors, v1') : 'v1 and v2 mixed', delay: 0.5 })
  ctx.emit({ hops: ['index', 'search'], color: o.comparable ? COLORS.hit : COLORS.error, tag: o.comparable ? 'most similar pair' : 'meaningless scores', delay: 0.9 })
  if (round % 2 === 0) ctx.log('encoder', `${fmt(o.runs)} model runs for ${fmt(s.n)} sentences: ${human(o.seconds)} on one V100${o.comparable ? '' : '; old and new vectors cannot be compared'}`, o.seconds > 3600 || !o.comparable ? 'warn' : 'ok')
  return 2.4
}

export function pipeStats(ctx: SimContext): Stat[] {
  const s = pipeParams(ctx.params)
  const o = pipeOutcome(s)
  return [
    { node: 'encoder', label: 'Seconds on one V100', value: secs(o.seconds), num: Math.round(o.seconds * 10) / 10, tone: o.seconds > 3600 ? 'bad' : 'good' },
    { node: 'encoder', label: 'Model runs', value: fmt(o.runs), num: o.runs },
    { node: 'search', label: 'Pairs compared', value: fmt(o.pairs), num: o.pairs },
    { node: 'index', label: 'Vectors stored', value: fmt(o.stored), num: o.stored },
    { node: 'index', label: 'Vectors comparable', value: o.comparable ? 'yes' : 'no', num: o.comparable ? 1 : 0, tone: o.comparable ? 'good' : 'bad', ...(o.comparable ? {} : { failure: 'vectors from two model versions are in one index' }) },
  ]
}

export function pipeConfig(ctx: SimContext): ConfigFile[] {
  const s = pipeParams(ctx.params)
  const o = pipeOutcome(s)
  return [
    { node: 'encoder', path: 'cost', text: o.cross
      ? `BERT reads both sentences of every pair:\n${fmt(s.n)} x ${fmt(s.n - 1)} / 2 = ${fmt(o.pairs)} runs\nat about 4.7 ms each: ${human(o.seconds)}`
      : `SBERT embeds each sentence once${o.reembed ? ', then again with v2' : ''}:\n${fmt(o.runs)} runs at ${fmt(SBERT_PER_SECOND)} a second: ${human(o.seconds)}\nthen ${fmt(o.pairs)} cosine comparisons, cheap` },
    { node: 'index', path: 'versions', text: o.cross ? 'no stored vectors' : s.upgrade === 'new' ? 'old sentences: model v1\nnew sentences: model v2\nscores between them are not meaningful' : `every vector from model ${o.reembed ? 'v2' : 'v1'}` },
  ]
}
