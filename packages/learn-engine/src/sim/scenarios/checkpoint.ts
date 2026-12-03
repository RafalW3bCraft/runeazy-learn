import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Training checkpoints: how often to save, what to save, and how much training survives failures ──
//
// The failure rate is Llama 3 405B's: 419 unexpected interruptions in a 54-day period on up to 16,384 H100 GPUs,
// one every 3.1 hours, scaled here in proportion to the GPU count. A failure stops the whole synchronous job, which
// restarts from the last checkpoint: the work since then is lost, on average half an interval, plus a restart that
// the model assumes takes 10 minutes (MegaScale reports its diagnostics take under 10) and the time to read the
// checkpoint back. A checkpoint holds BF16 weights (2 bytes a parameter) and, to resume training, the optimizer's
// fp32 weights, momentum and variance (12 bytes; ZeRO's count for mixed-precision Adam). Storage writes at 2 TB/s,
// the sustained rate of Llama 3's Tectonic storage fabric. A blocking save pauses training for the whole write; an
// asynchronous save (PyTorch DCP's async_save, CheckFreq's snapshot and persist) pauses only to copy the state to
// host memory, assumed to take 3 seconds (MegaScale reports several seconds after optimising it), and writes in the
// background; the next save cannot start before that write ends. Overheads use a first-order model:
// time lost = stall / interval + (interval / 2 + restart) / mean time between failures.

export const MODELS: Record<string, number> = { '8': 8e9, '70': 70e9, '405': 405e9 }
export const FAIL_GPU_HOURS = (54 * 24 * 16384) / 419
export const RESTART_MIN = 10
export const ASYNC_PAUSE_S = 3
export type Content = 'weights' | 'state' | 'full'
export type Mode = 'sync' | 'async'
export interface CkptSetup { model: string; gpus: number; interval: number; mode: Mode; content: Content; storage: number }

export function ckptParams(params: Params): CkptSetup {
  return {
    model: String(p(params, 'model', '405')),
    gpus: Number(p(params, 'gpus', 16384)),
    interval: Number(p(params, 'interval', 60)),
    mode: p(params, 'mode', 'sync') as Mode,
    content: p(params, 'content', 'full') as Content,
    storage: Number(p(params, 'storage', 2000)),
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10
const r2 = (x: number) => Math.round(x * 100) / 100

export function ckptOutcome(s: CkptSetup) {
  const params = MODELS[s.model] ?? MODELS['405']
  const bytes = params * (s.content === 'weights' ? 2 : 14)
  const writeS = bytes / (s.storage * 1e9)
  const perGpu = bytes / s.gpus
  const stallS = s.mode === 'async' ? ASYNC_PAUSE_S : writeS
  const mtbfH = FAIL_GPU_HOURS / s.gpus
  const mtbfS = mtbfH * 3600
  const tau = s.interval * 60
  const writeShare = stallS / tau
  const lostPerFailureS = tau / 2 + RESTART_MIN * 60 + writeS
  const lostShare = lostPerFailureS / mtbfS
  const effective = Math.max(0, 1 - writeShare - lostShare)
  const bestS = Math.max(Math.sqrt(2 * stallS * mtbfS), s.mode === 'async' ? writeS : 0)
  return {
    params, bytes,
    sizeTB: r2(bytes / 1e12),
    perGpuMB: Math.round(perGpu / 1e6),
    writeS: r1(writeS),
    stallS: r1(stallS),
    mtbfH: r2(mtbfH),
    failuresPerDay: r2(24 / mtbfH),
    lostMin: r1(lostPerFailureS / 60),
    stallPct: r2(writeShare * 100),
    lostPct: r1(lostShare * 100),
    effectivePct: r1(effective * 100),
    bestMin: r1(bestS / 60),
    exact: s.content === 'full',
    missing: s.content === 'weights' ? 'optimizer state' : s.content === 'state' ? 'data position and RNG' : 'nothing',
  }
}

/** One checkpoint a cycle, and every few cycles a failure that sends the job back to it. */
export function ckptCycle(round: number, ctx: SimContext) {
  const s = ckptParams(ctx.params)
  const o = ckptOutcome(s)
  if (s.mode === 'async') {
    ctx.emit({ hops: ['trainer', 'host'], color: COLORS.sync, tag: `copy ${o.perGpuMB} MB per GPU` })
    ctx.emit({ hops: ['host', 'storage'], color: COLORS.write, tag: `persist ${o.sizeTB} TB`, delay: 0.7 })
  } else {
    ctx.emit({ hops: ['trainer', 'storage'], color: COLORS.write, tag: `save ${o.sizeTB} TB, paused`, delay: 0.2 })
  }
  ctx.log('trainer', `checkpoint every ${s.interval} min: training pauses ${o.stallS} s each time`, 'info')
  if (round % 3 === 2) {
    ctx.emit({ hops: ['monitor', 'trainer'], color: COLORS.error, tag: 'GPU failed: restart', delay: 1.4 })
    ctx.emit({ hops: ['storage', 'trainer'], color: COLORS.request, tag: 'load last checkpoint', delay: 2 })
    ctx.log('monitor', `failure: about ${o.lostMin} min of work lost; one every ${o.mtbfH} h on ${s.gpus.toLocaleString('en-GB')} GPUs`, 'warn')
    if (!o.exact) ctx.log('trainer', `resumed without ${o.missing}: not the run that was interrupted`, 'warn')
  }
  return 2.8
}

export function ckptStats(ctx: SimContext): Stat[] {
  const s = ckptParams(ctx.params)
  const o = ckptOutcome(s)
  return [
    { node: 'storage', label: 'Checkpoint size', value: `${o.sizeTB} TB`, num: o.sizeTB },
    { node: 'trainer', label: 'Pause per checkpoint', value: `${o.stallS} s`, num: o.stallS },
    { node: 'monitor', label: 'Failures per day', value: String(o.failuresPerDay), num: o.failuresPerDay },
    { node: 'monitor', label: 'Lost per failure', value: `${o.lostMin} min`, num: o.lostMin, tone: o.lostMin > 30 ? 'bad' : 'neutral' },
    { node: 'trainer', label: 'Effective training time', value: `${o.effectivePct}%`, num: o.effectivePct, tone: o.effectivePct < 90 ? 'bad' : 'good' },
    { node: 'trainer', label: 'Best interval', value: `${o.bestMin} min`, num: o.bestMin },
    { node: 'storage', label: 'Resumes exactly', value: o.exact ? 'yes' : 'no', num: o.exact ? 1 : 0, tone: o.exact ? 'good' : 'bad' },
  ]
}

export function ckptConfig(ctx: SimContext): ConfigFile[] {
  const s = ckptParams(ctx.params)
  const o = ckptOutcome(s)
  const holds = { weights: 'model weights (BF16)', state: 'weights + optimizer (fp32 weights, momentum, variance)', full: 'weights + optimizer + scheduler, data position, RNG' }[s.content]
  return [
    { node: 'storage', path: 'checkpoint', text: `${s.model}B parameters on ${s.gpus.toLocaleString('en-GB')} GPUs\nholds: ${holds}\nsize: ${o.sizeTB} TB, ${o.perGpuMB} MB per GPU\nwrite at ${s.storage.toLocaleString('en-GB')} GB/s: ${o.writeS} s` },
    { node: 'trainer', path: 'save', text: `${s.mode === 'async' ? `async: copy to host memory (${o.stallS} s pause, assumed), write in the background (${o.writeS} s)` : `blocking: training waits for the whole write (${o.stallS} s)`}\nevery ${s.interval} min: ${o.stallPct}% of the time paused` },
    { node: 'monitor', path: 'failures', text: `mean time between failures: ${o.mtbfH} h (${o.failuresPerDay} a day)\nlost per failure: ${s.interval} / 2 + ${RESTART_MIN} min restart + read = ${o.lostMin} min\neffective training time: ${o.effectivePct}%\nbest interval sqrt(2 x pause x MTBF): ${o.bestMin} min` },
  ]
}
