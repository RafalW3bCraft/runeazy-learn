import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Training and inference: the one-off cost of learning against the running cost of answering ──
//
// Training a dense transformer takes about 6 x parameters x training tokens FLOPs; Llama 3 405B's 3.8 x 10^25 FLOPs
// on 15.6T tokens matches that. Generating each token at inference takes about 2 x parameters FLOPs. The three
// models are Llama 3's sizes; the 8B and 70B are assumed to see 15T tokens, the corpus size Meta gives. Training runs
// on 16,384 H100s at 400 TFLOPs each (Llama 3's measured rate at that scale); inference is assumed to reach the same
// 400 TFLOPs per GPU, though real serving is often limited by memory bandwidth instead.

export const MODELS: Record<string, { params: number; tokens: number }> = {
  '8': { params: 8e9, tokens: 15e12 },
  '70': { params: 70e9, tokens: 15e12 },
  '405': { params: 405e9, tokens: 15.6e12 },
}
export const GPU_FLOPS = 400e12
export const TRAIN_GPUS = 16384
export interface TiSetup { model: string; daily: number }

export function tiParams(params: Params): TiSetup {
  return { model: String(p(params, 'model', '405')), daily: Number(p(params, 'daily', 1e11)) }
}

const sig = (x: number) => Number(x.toPrecision(2))

export function tiOutcome(s: TiSetup) {
  const m = MODELS[s.model] ?? MODELS['405']
  const train = 6 * m.params * m.tokens
  const perToken = 2 * m.params
  const inferDay = perToken * s.daily
  const trainDays = train / (GPU_FLOPS * TRAIN_GPUS) / 86400
  const breakEven = train / inferDay
  const serveGpus = inferDay / (GPU_FLOPS * 86400)
  return {
    m, train, perToken, inferDay,
    trainExp: train.toExponential(1),
    trainDays: Math.round(trainDays * 10) / 10,
    breakEvenDays: breakEven < 10 ? Math.round(breakEven * 10) / 10 : Math.round(breakEven),
    serveGpus: serveGpus < 10 ? Math.round(serveGpus * 10) / 10 : Math.round(serveGpus),
    perTokenG: sig(perToken / 1e9),
  }
}

const dailyLabel = (d: number) => (d >= 1e12 ? `${d / 1e12}T` : `${d / 1e9}B`)

/** Training is one long job; inference is a stream of small ones that never stops. */
export function tiCycle(round: number, ctx: SimContext) {
  const s = tiParams(ctx.params)
  const o = tiOutcome(s)
  if (round % 3 === 0) {
    ctx.emit({ hops: ['data', 'training', 'model'], color: COLORS.sync, tag: `${o.trainExp} FLOPs, once` })
    ctx.log('training', `${s.model}B on ${(o.m.tokens / 1e12).toLocaleString('en-GB')}T tokens: ${o.trainExp} FLOPs, ${o.trainDays} days on ${TRAIN_GPUS.toLocaleString('en-GB')} GPUs`, 'info')
  }
  ctx.emit({ hops: ['users', 'model', 'users'], color: COLORS.request, tag: `${o.perTokenG} GFLOPs per token`, delay: 0.4 })
  ctx.log('model', `${dailyLabel(s.daily)} tokens a day: inference matches training's compute after ${o.breakEvenDays.toLocaleString('en-GB')} days`, o.breakEvenDays < 365 ? 'warn' : 'info')
  return 2.6
}

export function tiStats(ctx: SimContext): Stat[] {
  const s = tiParams(ctx.params)
  const o = tiOutcome(s)
  return [
    { node: 'training', label: 'Training compute', value: `${o.trainExp} FLOPs`, num: o.train },
    { node: 'training', label: 'Training days, 16K GPUs', value: String(o.trainDays), num: o.trainDays },
    { node: 'model', label: 'GFLOPs per token', value: String(o.perTokenG), num: o.perTokenG },
    { node: 'users', label: 'Days to match training', value: o.breakEvenDays.toLocaleString('en-GB'), num: o.breakEvenDays, tone: o.breakEvenDays < 365 ? 'bad' : 'neutral' },
    { node: 'users', label: 'GPUs serving all day', value: String(o.serveGpus), num: o.serveGpus },
  ]
}

export function tiConfig(ctx: SimContext): ConfigFile[] {
  const s = tiParams(ctx.params)
  const o = tiOutcome(s)
  return [
    { node: 'training', path: 'training', text: `6 x ${s.model}B params x ${(o.m.tokens / 1e12).toLocaleString('en-GB')}T tokens = ${o.trainExp} FLOPs\nat 400 TFLOPs x ${TRAIN_GPUS.toLocaleString('en-GB')} GPUs: ${o.trainDays} days` },
    { node: 'users', path: 'inference', text: `2 x ${s.model}B = ${o.perTokenG} GFLOPs per token\n${dailyLabel(s.daily)} tokens a day: ${(o.inferDay).toExponential(1)} FLOPs a day\nmatches training after ${o.breakEvenDays.toLocaleString('en-GB')} days (3 x training tokens / daily tokens)\nGPUs busy all day: ${o.serveGpus}` },
  ]
}
