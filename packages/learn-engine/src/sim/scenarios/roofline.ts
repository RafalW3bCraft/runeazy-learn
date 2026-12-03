import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── GPU memory bandwidth: is a kernel limited by bytes moved or by arithmetic? ──
//
// The roofline arithmetic of NVIDIA's GPU Performance Background guide. A kernel needs its bytes moved between HBM
// and the chip and its operations done; at full speed the first takes bytes / bandwidth and the second operations
// / math rate, and the longer of the two sets the time. The operations are the guide's own examples: a linear layer
// with 1,024 inputs and 4,096 outputs, and a ReLU over the same 4,096 outputs. Peak figures are the vendors':
// V100 125 FP16 Tensor TFLOPS and about 900 GB/s; A100 312 and 2,039 GB/s; H100 SXM 989 dense (1,979 listed with
// sparsity) and 3.35 TB/s. A strided access pattern wastes half of every memory transaction, as in the CUDA guide.

export const IN = 1024
export const OUT = 4096
export interface Gpu { name: string; tflops: number; gbps: number }
export const GPUS: Record<string, Gpu> = {
  v100: { name: 'V100', tflops: 125, gbps: 900 },
  a100: { name: 'A100 80GB', tflops: 312, gbps: 2039 },
  h100: { name: 'H100 SXM', tflops: 989.5, gbps: 3350 },
}
export type Op = 'linear' | 'relu'
export type Access = 'contiguous' | 'stride2'
export interface RooflineSetup { gpu: string; op: Op; batch: number; weightBytes: number; access: Access }

export function rooflineParams(params: Params): RooflineSetup {
  return {
    gpu: String(p(params, 'gpu', 'h100')),
    op: p(params, 'op', 'linear') as Op,
    batch: Number(p(params, 'batch', 1)),
    weightBytes: Number(p(params, 'weightBytes', 2)),
    access: p(params, 'access', 'contiguous') as Access,
  }
}

/** Operations and bytes for one call, each input read once and each output written once. */
export function work(s: RooflineSetup) {
  if (s.op === 'relu') {
    const n = s.batch * OUT
    return { flops: n, weightBytes: 0, inBytes: 2 * n, outBytes: 2 * n }
  }
  return { flops: 2 * s.batch * IN * OUT, weightBytes: s.weightBytes * IN * OUT, inBytes: 2 * s.batch * IN, outBytes: 2 * s.batch * OUT }
}

/** Microseconds to 3 significant figures. */
const us = (seconds: number) => Number((seconds * 1e6).toPrecision(3))

export function roofline(s: RooflineSetup) {
  const gpu = GPUS[s.gpu] ?? GPUS.h100
  const w = work(s)
  const bytes = w.weightBytes + w.inBytes + w.outBytes
  /** Share of each memory transaction the kernel uses: half of it with a stride of 2. */
  const efficiency = s.access === 'stride2' ? 0.5 : 1
  const mathS = w.flops / (gpu.tflops * 1e12)
  const memS = bytes / (gpu.gbps * 1e9 * efficiency)
  const time = Math.max(mathS, memS)
  const intensity = w.flops / bytes
  const ridge = (gpu.tflops * 1e12) / (gpu.gbps * 1e9)
  return {
    gpu, ...w, bytes, efficiency,
    intensity: Math.round(intensity * 100) / 100,
    ridge: Math.round(ridge),
    limit: memS >= mathS ? 'memory' : 'math',
    timeUs: us(time),
    mathUs: us(mathS),
    memUs: us(memS),
    tflops: Math.round((w.flops / time / 1e12) * 10) / 10,
    /** The CUDA guide's effective bandwidth: bytes the kernel asked for, divided by its time. */
    effGBs: Math.round(bytes / time / 1e9),
    mathBusyPct: Math.round((mathS / time) * 1000) / 10,
  }
}

const mib = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MiB` : `${(b / 1024).toFixed(0)} KiB`)

/** One kernel call a cycle: weights and inputs come in from HBM, the SMs compute, the output goes back to HBM. */
export function rooflineCycle(_round: number, ctx: SimContext) {
  const s = rooflineParams(ctx.params)
  const r = roofline(s)
  const slow = r.limit === 'memory'
  if (s.op === 'linear') ctx.emit({ hops: ['weights', 'sms'], color: slow ? COLORS.miss : COLORS.sync, tag: `W ${mib(r.weightBytes)}` })
  ctx.emit({ hops: ['acts', 'sms'], color: COLORS.request, tag: `x ${mib(r.inBytes)}`, delay: 0.2 })
  ctx.emit({ hops: ['sms', 'out'], color: COLORS.write, tag: `y ${mib(r.outBytes)}`, delay: 1.4 })
  ctx.log('sms', `${(r.flops / 1e6).toFixed(1)} MFLOP over ${mib(r.bytes)}: ${r.intensity} FLOP per byte, against ${r.ridge} for the ${r.gpu.name}`, 'info')
  ctx.log('sms', `${r.limit} limited: memory ${r.memUs} µs, math ${r.mathUs} µs; the tensor cores are busy ${r.mathBusyPct}% of the time`, slow ? 'warn' : 'ok')
  if (s.access === 'stride2') ctx.log('weights', 'stride of 2: each 32-byte transaction carries 16 useful bytes', 'warn')
  return 2.6
}

export function rooflineStats(ctx: SimContext): Stat[] {
  const s = rooflineParams(ctx.params)
  const r = roofline(s)
  return [
    { node: 'sms', label: 'Arithmetic intensity', value: `${r.intensity} FLOP/B`, num: r.intensity },
    { node: 'sms', label: 'GPU ops:byte', value: String(r.ridge), num: r.ridge },
    { node: 'sms', label: 'Limited by', value: r.limit, num: r.limit === 'memory' ? 0 : 1, tone: r.limit === 'memory' ? 'bad' : 'good' },
    { node: 'out', label: 'Kernel time', value: `${r.timeUs} µs`, num: r.timeUs },
    { node: 'sms', label: 'Achieved TFLOPS', value: String(r.tflops), num: r.tflops },
    { node: 'weights', label: 'Effective bandwidth', value: `${r.effGBs} GB/s`, num: r.effGBs },
    { node: 'sms', label: 'Tensor cores busy', value: `${r.mathBusyPct}%`, num: r.mathBusyPct, tone: r.mathBusyPct < 50 ? 'bad' : 'good' },
  ]
}

export function rooflineConfig(ctx: SimContext): ConfigFile[] {
  const s = rooflineParams(ctx.params)
  const r = roofline(s)
  const op = s.op === 'linear'
    ? `linear layer: y = x W, x is ${s.batch} x ${IN}, W is ${IN} x ${OUT}\nFLOPs = 2 x ${s.batch} x ${IN} x ${OUT} = ${r.flops.toLocaleString('en-GB')}\nbytes = W ${r.weightBytes.toLocaleString('en-GB')} (${s.weightBytes} per weight) + x ${r.inBytes.toLocaleString('en-GB')} + y ${r.outBytes.toLocaleString('en-GB')}`
    : `ReLU over ${s.batch} x ${OUT} values: y = max(0, x)\nFLOPs = ${r.flops.toLocaleString('en-GB')} (one per value)\nbytes = read ${r.inBytes.toLocaleString('en-GB')} + write ${r.outBytes.toLocaleString('en-GB')}`
  return [
    { node: 'sms', path: 'operation', text: `${op}\narithmetic intensity = ${r.intensity} FLOP per byte` },
    { node: 'weights', path: 'GPU', text: `${r.gpu.name}: ${r.gpu.tflops} FP16 tensor TFLOPS (dense), ${r.gpu.gbps.toLocaleString('en-GB')} GB/s HBM\nops:byte = ${r.ridge}\naccess: ${s.access === 'stride2' ? 'stride 2, half of each transaction used' : 'contiguous, coalesced'}` },
    { node: 'out', path: 'time', text: `memory: ${r.memUs} µs   math: ${r.mathUs} µs\nkernel: ${r.timeUs} µs (${r.limit} limited)\neffective bandwidth: ${r.effGBs} GB/s   achieved: ${r.tflops} TFLOPS` },
  ]
}
