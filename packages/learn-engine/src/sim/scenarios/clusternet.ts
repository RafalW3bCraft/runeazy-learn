import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── GPU cluster networks: how long the gradient all-reduce takes, and how much of it the step waits for ──
//
// Data-parallel training of the 1.7B-parameter model from Megatron-LM's Table 1 on H100 servers of 8 GPUs. Each GPU
// trains on 4 sequences of 2,048 tokens a step: 6 x parameters x tokens floating-point operations (Kaplan et al.),
// at 40% of the H100's 989.5 dense BF16 TFLOPS (Llama 3 405B ran at 38 to 43%). The backward pass is two thirds of
// that time. Then every GPU all-reduces its 3.4 GB of BF16 gradients. As the NCCL tests define bus bandwidth, an
// all-reduce of S bytes over n ranks takes at best S x 2(n - 1)/n / B, where B is the bandwidth each rank has to
// the outside world. Inside a server that is NVLink: 900 GB/s per Hopper GPU counting both directions, 450 GB/s
// each way. Across servers the model assumes the traffic is spread over every NIC in the server, so B is the smaller
// of NVLink and the server's total network bandwidth. Latency, congestion and switch oversubscription are left out.

export const PARAMS = 1.7e9
export const GRAD_BYTES = 2 * PARAMS
export const GPUS_PER_SERVER = 8
export const TOKENS_PER_GPU = 4 * 2048
export const PEAK_TFLOPS = 989.5
export const MFU = 0.4
export const NVLINK_GBS = 450
export interface Network { label: string; nics: number; gbits: number }
export const NETWORKS: Record<string, Network> = {
  '8x400': { label: '8 x 400 Gb/s NICs', nics: 8, gbits: 400 },
  '8x200': { label: '8 x 200 Gb/s NICs', nics: 8, gbits: 200 },
  '1x100': { label: '1 x 100 Gb/s NIC', nics: 1, gbits: 100 },
}
export interface NetSetup { gpus: number; network: string; overlap: boolean; straggler: boolean }

export function netParams(params: Params): NetSetup {
  return {
    gpus: Number(p(params, 'gpus', 8)),
    network: String(p(params, 'network', '8x400')),
    overlap: p(params, 'overlap', 'off') === 'on',
    straggler: p(params, 'straggler', 'none') === 'slow',
  }
}

const ms = (s: number) => Math.round(s * 10000) / 10

export function netOutcome(s: NetSetup) {
  const net = NETWORKS[s.network] ?? NETWORKS['8x400']
  const servers = Math.max(1, Math.ceil(s.gpus / GPUS_PER_SERVER))
  const serverGBs = (net.nics * net.gbits) / 8
  const busGBs = servers === 1 ? NVLINK_GBS : Math.min(NVLINK_GBS, serverGBs)
  const ring = s.gpus > 1 ? (2 * (s.gpus - 1)) / s.gpus : 0
  const allReduce = (GRAD_BYTES * ring) / (busGBs * 1e9)
  const ideal = (6 * PARAMS * TOKENS_PER_GPU) / (PEAK_TFLOPS * 1e12 * MFU)
  /** A machine about 10% slower at the same computation, as MegaScale found: every other GPU waits for it. */
  const compute = s.straggler ? ideal * 1.1 : ideal
  const backward = (compute * 2) / 3
  const exposed = s.overlap ? Math.max(0, allReduce - backward) : allReduce
  const step = compute + exposed
  return {
    net, servers, serverGBs, busGBs, ring,
    allReduceMs: ms(allReduce),
    idealMs: ms(ideal),
    computeMs: ms(compute),
    backwardMs: ms(backward),
    exposedMs: ms(exposed),
    stepMs: ms(step),
    efficiencyPct: Math.round((ideal / step) * 1000) / 10,
    tokensPerS: Math.round((s.gpus * TOKENS_PER_GPU) / step),
    crossesNetwork: servers > 1,
  }
}

/** One training step a cycle: compute on both servers, then the gradients go round the ring. */
export function netCycle(_round: number, ctx: SimContext) {
  const s = netParams(ctx.params)
  const o = netOutcome(s)
  const slow = o.exposedMs > o.computeMs * 0.25
  ctx.emit({ hops: ['gpus0', 'nvs0'], color: COLORS.sync, tag: 'reduce in server', delay: 0.2 })
  if (o.crossesNetwork) {
    ctx.emit({ hops: ['gpus0', 'nic0', 'fabric', 'nic1', 'gpus1'], color: slow ? COLORS.miss : COLORS.request, tag: `gradients ${s.network}`, delay: 0.6 })
    ctx.emit({ hops: ['gpus1', 'nic1', 'fabric', 'nic0', 'gpus0'], color: slow ? COLORS.miss : COLORS.write, tag: 'summed gradients', delay: 1.6 })
  }
  ctx.log('gpus0', `compute ${o.computeMs} ms, all-reduce ${o.allReduceMs} ms at ${o.busGBs} GB/s bus bandwidth; the step waits ${o.exposedMs} ms for it`, slow ? 'warn' : 'ok')
  if (s.straggler) ctx.log('gpus1', `one GPU computes 10% slower: all ${s.gpus} wait for it at the all-reduce`, 'warn')
  if (!o.crossesNetwork) ctx.log('nvs0', 'all 8 GPUs are in one server: the all-reduce never leaves NVLink', 'info')
  return 2.8
}

export function netStats(ctx: SimContext): Stat[] {
  const s = netParams(ctx.params)
  const o = netOutcome(s)
  return [
    { node: 'fabric', label: 'Bus bandwidth', value: `${o.busGBs} GB/s`, num: o.busGBs },
    { node: 'fabric', label: 'All-reduce time', value: `${o.allReduceMs} ms`, num: o.allReduceMs },
    { node: 'gpus0', label: 'Compute time', value: `${o.computeMs} ms`, num: o.computeMs },
    { node: 'gpus0', label: 'Waiting on network', value: `${o.exposedMs} ms`, num: o.exposedMs, tone: o.exposedMs > o.computeMs * 0.25 ? 'bad' : 'good' },
    { node: 'gpus1', label: 'Step time', value: `${o.stepMs} ms`, num: o.stepMs },
    { node: 'gpus1', label: 'Scaling efficiency', value: `${o.efficiencyPct}%`, num: o.efficiencyPct, tone: o.efficiencyPct < 80 ? 'bad' : 'good' },
    { node: 'gpus1', label: 'Tokens per second', value: o.tokensPerS.toLocaleString('en-GB'), num: o.tokensPerS },
  ]
}

export function netConfig(ctx: SimContext): ConfigFile[] {
  const s = netParams(ctx.params)
  const o = netOutcome(s)
  return [
    { node: 'gpus0', path: 'training step', text: `model: ${PARAMS / 1e9}B parameters, data parallel on ${s.gpus} GPUs (${o.servers} server${o.servers === 1 ? '' : 's'})\ncompute: 6 x ${PARAMS / 1e9}e9 x ${TOKENS_PER_GPU.toLocaleString('en-GB')} tokens / (${PEAK_TFLOPS} TFLOPS x ${MFU * 100}%) = ${o.idealMs} ms${s.straggler ? `\nslowest GPU: 10% slower, ${o.computeMs} ms` : ''}\ngradients: ${GRAD_BYTES / 1e9} GB of BF16` },
    { node: 'fabric', path: 'network', text: `inside a server: NVLink, ${NVLINK_GBS} GB/s each way per GPU\nbetween servers: ${o.net.label} per server = ${o.serverGBs} GB/s\nbus bandwidth: ${o.busGBs} GB/s` },
    { node: 'gpus1', path: 'all-reduce', text: `time = ${GRAD_BYTES / 1e9} GB x 2(n - 1)/n / ${o.busGBs} GB/s = ${o.allReduceMs} ms\noverlap with backward: ${s.overlap ? `on, hides up to ${o.backwardMs} ms` : 'off'}\nstep = ${o.computeMs} + ${o.exposedMs} = ${o.stepMs} ms` },
  ]
}
