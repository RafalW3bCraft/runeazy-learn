import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Model parallelism: four ways to split one training step over GPUs ──
//
// Model shapes are three rows of Megatron-LM's Table 1 (1.7B, 7.5B and 18.4B parameters), trained on a batch of
// 16 sequences of 2,048 tokens. Memory is ZeRO's count for mixed-precision Adam: 16 bytes a parameter (fp16
// weights and gradients, fp32 weights, momentum and variance); activations are left out. Data parallelism copies
// all of it to every GPU and all-reduces the gradients; fully sharded data parallelism (ZeRO-3, FSDP) splits it
// and moves 1.5 times as much; tensor parallelism splits every layer's matrices and all-reduces activations 4 times
// a layer (Megatron); pipeline parallelism splits the layers into stages, sends activations between them, and
// leaves stages idle for (p - 1) / (m + p - 1) of the step. A ring all-reduce sends 2 (N - 1) / N times the data.

export const MODELS: Record<string, { params: number; hidden: number; layers: number }> = {
  '1.7': { params: 1.7e9, hidden: 2304, layers: 24 },
  '7.5': { params: 7.5e9, hidden: 4096, layers: 36 },
  '18.4': { params: 18.4e9, hidden: 6144, layers: 40 },
}
export const SEQUENCES = 16
export const SEQ_LEN = 2048
export const BYTES_PER_PARAM = 16
export const GPU_GB = 80
export type Strategy = 'data' | 'sharded' | 'tensor' | 'pipeline'
export interface ParallelSetup { strategy: Strategy; gpus: number; model: string; micro: number }

export function parallelParams(params: Params): ParallelSetup {
  return {
    strategy: p(params, 'strategy', 'data') as Strategy,
    gpus: Number(p(params, 'gpus', 1)),
    model: String(p(params, 'model', '1.7')),
    micro: Number(p(params, 'micro', 1)),
  }
}

export function parallelOutcome(s: ParallelSetup) {
  const m = MODELS[s.model] ?? MODELS['1.7']
  const n = s.gpus
  const states = BYTES_PER_PARAM * m.params
  const statesPerGpu = s.strategy === 'data' ? states : states / n
  const ring = n > 1 ? (2 * (n - 1)) / n : 0
  const grads = 2 * m.params
  /** One fp16 activation tensor for the whole batch: tokens x hidden x 2 bytes. */
  const act = SEQUENCES * SEQ_LEN * m.hidden * 2
  let sent = 0
  if (s.strategy === 'data') sent = ring * grads
  if (s.strategy === 'sharded') sent = 1.5 * ring * grads
  if (s.strategy === 'tensor') sent = m.layers * 4 * ring * act
  if (s.strategy === 'pipeline') sent = n > 2 ? 2 * act : n === 2 ? act : 0
  const idle = s.strategy === 'pipeline' && n > 1 ? (n - 1) / (s.micro + n - 1) : 0
  const per = (b: number) => Math.round((b / 1e9) * 10) / 10
  return {
    model: m,
    statesGB: per(states),
    statesPerGpuGB: per(statesPerGpu),
    fits: statesPerGpu <= GPU_GB * 1e9,
    sentGB: per(sent),
    actMB: Math.round(act / 1e6),
    idlePct: Math.round(idle * 1000) / 10,
    bubbleOfIdeal: s.strategy === 'pipeline' && n > 1 ? Math.round(((n - 1) / s.micro) * 100) / 100 : 0,
    layersPerStage: s.strategy === 'pipeline' ? Math.ceil(m.layers / n) : m.layers,
  }
}

const gpuNode = (i: number) => `g${i}`

/** One step a cycle, drawn on up to four GPUs: work goes out, then whatever the strategy must exchange. */
export function parallelCycle(round: number, ctx: SimContext) {
  const s = parallelParams(ctx.params)
  const o = parallelOutcome(s)
  const shown = Math.min(s.gpus, 4)
  const ids = Array.from({ length: shown }, (_, i) => i)
  if (!o.fits) {
    ctx.emit({ hops: ['batch', 'g0'], color: COLORS.error, tag: 'load model states', dropAt: 1, dropTag: 'out of memory' })
    ctx.log('g0', `CUDA out of memory: ${o.statesPerGpuGB} GB of model states on an ${GPU_GB} GB GPU`, 'err')
    return 2.5
  }
  if (s.strategy === 'pipeline' && s.gpus > 1) {
    const k = round % s.micro
    ctx.emit({ hops: ['batch', 'g0'], color: COLORS.request, tag: `microbatch ${k + 1} of ${s.micro}` })
    const chain = ids.map(gpuNode)
    if (chain.length > 1) ctx.emit({ hops: chain, color: COLORS.sync, tag: 'activations', delay: 0.6 })
    if (chain.length > 1) ctx.emit({ hops: [...chain].reverse(), color: COLORS.write, tag: 'gradients', delay: 2 })
    ctx.log('g0', `stage 0 of ${s.gpus}: layers 1 to ${o.layersPerStage}; each stage idles ${o.idlePct}% of the step`, o.idlePct > 25 ? 'warn' : 'info')
    return 3.2
  }
  ids.forEach((i) => ctx.emit({ hops: ['batch', gpuNode(i)], color: COLORS.request, tag: s.strategy === 'tensor' ? 'whole batch' : `${SEQUENCES / s.gpus} sequences`, delay: i * 0.15 }))
  if (s.gpus > 1) {
    const tag = s.strategy === 'tensor' ? 'all-reduce x4 a layer' : s.strategy === 'sharded' ? 'gather, scatter' : 'all-reduce grads'
    ids.forEach((i) => ctx.emit({ hops: [gpuNode(i), gpuNode((i + 1) % shown)], color: s.strategy === 'tensor' ? COLORS.miss : COLORS.sync, tag, delay: 1.2 + i * 0.15 }))
  }
  ctx.log('batch', `${s.strategy === 'data' ? 'data parallel' : s.strategy === 'sharded' ? 'fully sharded data parallel' : 'tensor parallel'} over ${s.gpus} GPU${s.gpus === 1 ? '' : 's'}: ${o.statesPerGpuGB} GB of model states each, ${o.sentGB} GB sent each per step`, 'info')
  if (s.gpus > 4) ctx.log('batch', `GPUs 4 to ${s.gpus - 1} are not drawn`, 'info')
  return 2.6
}

export function parallelStats(ctx: SimContext): Stat[] {
  const s = parallelParams(ctx.params)
  const o = parallelOutcome(s)
  return [
    { node: 'g0', label: 'Model states per GPU', value: `${o.statesPerGpuGB} GB`, num: o.statesPerGpuGB, tone: o.fits ? 'good' : 'bad', ...(o.fits ? {} : { failure: `${o.statesPerGpuGB} GB does not fit in ${GPU_GB} GB` }) },
    { node: 'g0', label: `Fits in ${GPU_GB} GB`, value: o.fits ? 'yes' : 'no', num: o.fits ? 1 : 0, tone: o.fits ? 'good' : 'bad' },
    { node: 'g1', label: 'Sent per GPU per step', value: `${o.sentGB} GB`, num: o.sentGB },
    { node: 'batch', label: 'Pipeline idle', value: `${o.idlePct}%`, num: o.idlePct, tone: o.idlePct > 25 ? 'bad' : 'neutral' },
    { node: 'batch', label: 'Model states in all', value: `${o.statesGB} GB`, num: o.statesGB },
  ]
}

export function parallelConfig(ctx: SimContext): ConfigFile[] {
  const s = parallelParams(ctx.params)
  const o = parallelOutcome(s)
  const holds = {
    data: 'every GPU: all layers, all weights, gradients and optimizer states; 1/N of the batch',
    sharded: 'every GPU: 1/N of the weights, gradients and optimizer states, gathered layer by layer; 1/N of the batch',
    tensor: 'every GPU: 1/N of every weight matrix; the whole batch',
    pipeline: `every GPU: ${o.layersPerStage} consecutive layers; the batch in ${s.micro} microbatches`,
  }[s.strategy]
  return [
    { node: 'batch', path: 'model and batch', text: `${s.model}B parameters: hidden ${o.model.hidden}, ${o.model.layers} layers (Megatron-LM Table 1)\nbatch: ${SEQUENCES} sequences x ${SEQ_LEN} tokens\nmodel states: 16 bytes x parameters = ${o.statesGB} GB` },
    { node: 'g0', path: 'what each GPU holds', text: `${holds}\nper GPU: ${o.statesPerGpuGB} GB of ${GPU_GB} GB` },
    { node: 'g1', path: 'communication per step', text: s.strategy === 'tensor'
      ? `4 all-reduces a layer x ${o.model.layers} layers, ${o.actMB} MB each\nsent per GPU: ${o.sentGB} GB`
      : s.strategy === 'pipeline'
        ? `activations forward and gradients back between stages, ${o.actMB} MB a step each way\nsent per GPU: ${o.sentGB} GB\nidle: (p - 1) / (m + p - 1) = ${o.idlePct}%`
        : `${s.strategy === 'sharded' ? 'all-gather weights twice, reduce-scatter gradients once' : 'all-reduce the fp16 gradients'}\nsent per GPU: ${o.sentGB} GB` },
  ]
}
