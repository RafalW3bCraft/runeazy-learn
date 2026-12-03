import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Fine-tuning: change every weight, or train a small low-rank update ──
//
// Hu et al. (Microsoft, 2021) adapted GPT-3 175B (96 layers, width 12,288) with LoRA: each adapted attention matrix
// W is frozen and a trainable update B·A of rank r is added, costing 2 × 12,288 × r parameters per matrix per layer.
// WikiSQL validation accuracy by matrices and rank is from the paper's Table 6; full fine-tuning (175,255.8M
// trainable parameters) reaches 73.8% (Table 4). Training memory: 1.2 TB for full fine-tuning with Adam, 350 GB
// with LoRA (section 4.2). Checkpoint size assumes 2 bytes (FP16) per trainable parameter.

export const LAYERS = 96
export const D_MODEL = 12288
export const FULL_PARAMS_M = 175255.8
export const RANKS = [1, 2, 4, 8, 64]
export const WIKISQL: Record<string, number[]> = {
  q: [68.8, 69.6, 70.5, 70.4, 70.0],
  qv: [73.4, 73.3, 73.7, 73.8, 73.5],
  qkvo: [74.1, 73.7, 74.0, 74.0, 73.9],
}
export const FULL_WIKISQL = 73.8
const MATRICES: Record<string, number> = { q: 1, qv: 2, qkvo: 4 }
export interface LoraSetup { method: string; weights: string; rank: number }

export function loraParams(params: Params): LoraSetup {
  return { method: String(p(params, 'method', 'lora')), weights: String(p(params, 'weights', 'qv')), rank: Number(p(params, 'rank', 4)) }
}

export function loraOutcome(s: LoraSetup) {
  const full = s.method === 'full'
  const rank = RANKS.includes(s.rank) ? s.rank : 4
  const mats = MATRICES[s.weights] ?? 2
  const trainable = full ? FULL_PARAMS_M * 1e6 : LAYERS * mats * 2 * D_MODEL * rank
  const trainableM = Math.round(trainable / 1e5) / 10
  const accuracy = full ? FULL_WIKISQL : (WIKISQL[s.weights] ?? WIKISQL.qv)[RANKS.indexOf(rank)]
  return {
    full, rank, mats, trainable, trainableM, accuracy,
    fewer: Math.round((FULL_PARAMS_M * 1e6) / trainable),
    checkpointMB: Math.round((trainable * 2) / 1e5) / 10,
    memoryGB: full ? 1200 : 350,
  }
}

const fmt = (n: number) => n.toLocaleString('en-GB')

/** Examples flow into training; only the trainable weights change, and only they are saved. */
export function loraCycle(round: number, ctx: SimContext) {
  const s = loraParams(ctx.params)
  const o = loraOutcome(s)
  ctx.emit({ hops: ['data', 'adapter'], color: COLORS.request, tag: 'a batch of examples' })
  ctx.emit({ hops: ['base', 'adapter'], color: o.full ? COLORS.miss : COLORS.sync, tag: o.full ? 'all 175B weights train' : 'frozen 175B weights', delay: 0.4 })
  ctx.emit({ hops: ['adapter', 'checkpoint'], color: o.full ? COLORS.miss : COLORS.hit, tag: o.full ? `${fmt(Math.round(o.checkpointMB / 1000))} GB` : `${o.checkpointMB} MB`, delay: 0.8 })
  if (round % 2 === 0) ctx.log('adapter', o.full ? `full fine-tuning: ${fmt(FULL_PARAMS_M)}M trainable parameters, WikiSQL ${o.accuracy}%` : `LoRA rank ${o.rank} on ${o.mats} matrices: ${o.trainableM}M trainable, WikiSQL ${o.accuracy}%`, o.accuracy < 72 ? 'warn' : 'ok')
  return 2.4
}

export function loraStats(ctx: SimContext): Stat[] {
  const s = loraParams(ctx.params)
  const o = loraOutcome(s)
  return [
    { node: 'adapter', label: 'WikiSQL accuracy', value: o.accuracy.toFixed(1), num: o.accuracy, tone: o.accuracy >= 73 ? 'good' : 'bad' },
    { node: 'adapter', label: 'Trainable (millions)', value: String(o.full ? Math.round(o.trainableM) : o.trainableM), num: o.trainableM },
    { node: 'adapter', label: 'Times fewer than full', value: String(o.fewer), num: o.fewer },
    { node: 'checkpoint', label: 'Checkpoint (MB)', value: String(o.full ? Math.round(o.checkpointMB) : o.checkpointMB), num: o.checkpointMB },
    { node: 'base', label: 'Training memory (GB)', value: String(o.memoryGB), num: o.memoryGB },
  ]
}

export function loraConfig(ctx: SimContext): ConfigFile[] {
  const s = loraParams(ctx.params)
  const o = loraOutcome(s)
  return [
    { node: 'adapter', path: 'trainable', text: o.full
      ? `full fine-tuning: every weight trains\n${fmt(FULL_PARAMS_M)}M parameters`
      : `LoRA: W + B·A, rank ${o.rank}, on ${o.mats} attention matrix${o.mats > 1 ? 'es' : ''}\n${LAYERS} layers x ${o.mats} x 2 x ${fmt(D_MODEL)} x ${o.rank}\n= ${fmt(o.trainable)} parameters` },
    { node: 'checkpoint', path: 'saved', text: `${o.full ? 'a whole model copy' : 'only A and B'}: ${o.full ? fmt(Math.round(o.checkpointMB / 1000)) + ' GB' : o.checkpointMB + ' MB'} at 2 bytes a parameter\nWikiSQL accuracy ${o.accuracy}% (Hu et al., 2021)` },
  ]
}
