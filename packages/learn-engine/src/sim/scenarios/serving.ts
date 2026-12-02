import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Model serving: prefill and decode, batching, KV cache blocks, and TTFT / ITL / tokens per second ──
//
// A teaching model of an LLM inference engine that runs in steps (iterations). In each step the GPU runs the
// prompts of newly admitted requests (prefill, which also yields each one's first token) and one more token for
// every request already decoding. Step time is a linear model with illustrative constants, not a measurement.

/** Illustrative step-time model: fixed cost per step, per prompt token prefilled, per sequence decoded. */
export const STEP_MS = 6
export const PREFILL_MS_PER_TOKEN = 0.03
export const DECODE_MS_PER_SEQ = 0.25
/** The workload: REQUESTS requests at a steady rate, each with OUTPUT_TOKENS tokens to generate. */
export const REQUESTS = 24
export const OUTPUT_TOKENS = 128
/** KV cache blocks hold BLOCK_TOKENS tokens; a request reserves blocks for its prompt plus its whole output. */
export const BLOCK_TOKENS = 16

/** Mixed output lengths, cycled over the requests: the same 128-token mean, from 16 to 240 tokens. */
export const MIXED_OUTPUTS = [16, 240, 48, 208, 80, 176, 112, 144]

export type Scheduling = 'continuous' | 'static'
export type Lengths = 'same' | 'mixed'
/**
 * `chunk` is a token budget per step for chunked prefill (0: prefill each prompt whole in one step). Decodes are
 * scheduled first, one token each, and prompt chunks fill the rest of the budget. `lengths` mixes output lengths.
 */
export interface ServingSetup { scheduling: Scheduling; rate: number; prompt: number; maxBatch: number; kvBlocks: number; chunk?: number; lengths?: Lengths }
export interface ServedRequest { id: number; arrival: number; admitted: number; firstToken: number; finished: number; tokenTimes: number[]; output: number; prefillLeft: number }
export interface ServingStep { start: number; ms: number; admitted: number[]; prefillTokens: number; decoding: number; finished: number[]; queue: number; blocksUsed: number; firsts: number[]; running: number }

export const outputOf = (id: number, lengths: Lengths = 'same') => (lengths === 'mixed' ? MIXED_OUTPUTS[id % MIXED_OUTPUTS.length] : OUTPUT_TOKENS)
/** The engine cannot know an output's length in advance, so it reserves for the longest output it allows. */
export const maxOutput = (lengths: Lengths = 'same') => (lengths === 'mixed' ? Math.max(...MIXED_OUTPUTS) : OUTPUT_TOKENS)
export const blocksFor = (prompt: number, lengths: Lengths = 'same') => Math.ceil((prompt + maxOutput(lengths)) / BLOCK_TOKENS)
export const stepMs = (prefillTokens: number, decoding: number) => STEP_MS + PREFILL_MS_PER_TOKEN * prefillTokens + DECODE_MS_PER_SEQ * decoding

/** Run the whole workload, step by step. Deterministic: the same setup always gives the same timeline. */
export function serve(setup: ServingSetup) {
  const { scheduling, rate, prompt, maxBatch, kvBlocks } = setup
  const chunk = setup.chunk ?? 0, lengths = setup.lengths ?? 'same'
  const need = blocksFor(prompt, lengths)
  const requests: ServedRequest[] = Array.from({ length: REQUESTS }, (_, id) => ({ id, arrival: (id * 1000) / rate, admitted: -1, firstToken: -1, finished: -1, tokenTimes: [], output: outputOf(id, lengths), prefillLeft: prompt }))
  const steps: ServingStep[] = []
  const running: ServedRequest[] = []
  let next = 0, now = 0, blocksUsed = 0
  const fits = () => running.length < maxBatch && blocksUsed + need <= kvBlocks
  // A prompt that cannot fit even in an empty cache is refused outright, as an engine refuses an over-long request.
  if (need > kvBlocks) return { requests, steps, need, ttftMean: 0, ttftWorst: 0, itlMean: 0, itlWorst: 0, tokensPerSecond: 0, largestBatch: 0, peakQueue: 0, fitInCache: 0, rejected: REQUESTS, slotUse: 0, longestStep: 0 }
  while (requests.some((r) => r.finished < 0)) {
    if (!running.length && next < REQUESTS && requests[next].arrival > now) now = requests[next].arrival
    const admitted: ServedRequest[] = []
    // Continuous (iteration-level) batching admits between any two steps; static batching only when the batch is empty.
    if (scheduling === 'continuous' || running.length === 0) {
      while (next < REQUESTS && requests[next].arrival <= now && fits()) {
        const r = requests[next++]
        r.admitted = now
        running.push(r)
        admitted.push(r)
        blocksUsed += need
      }
    }
    if (!running.length) continue
    // Decodes first, one token each; then prompt tokens, whole or in chunks that fill the rest of the budget.
    const decoding = running.filter((r) => r.prefillLeft === 0)
    let budget = chunk > 0 ? Math.max(0, chunk - decoding.length) : Infinity
    let prefillTokens = 0
    const firsts: ServedRequest[] = []
    for (const r of running) {
      if (r.prefillLeft === 0 || budget <= 0) continue
      const take = Math.min(r.prefillLeft, budget)
      r.prefillLeft -= take
      budget -= take
      prefillTokens += take
      if (r.prefillLeft === 0) firsts.push(r)
    }
    const ms = stepMs(prefillTokens, decoding.length)
    const start = now
    now += ms
    for (const r of [...decoding, ...firsts]) r.tokenTimes.push(now)
    for (const r of firsts) r.firstToken = now
    const done = running.filter((r) => r.tokenTimes.length === r.output)
    for (const r of done) {
      r.finished = now
      running.splice(running.indexOf(r), 1)
      blocksUsed -= need
    }
    const queue = requests.filter((r) => r.arrival <= now && r.admitted < 0).length
    steps.push({ start, ms, admitted: admitted.map((r) => r.id), prefillTokens, decoding: decoding.length, finished: done.map((r) => r.id), queue, blocksUsed: blocksUsed + done.length * need, firsts: firsts.map((r) => r.id), running: running.length + done.length })
  }
  const ttft = requests.map((r) => r.firstToken - r.arrival)
  const gaps = requests.flatMap((r) => r.tokenTimes.slice(1).map((t, i) => t - r.tokenTimes[i]))
  const first = requests[0].arrival, last = Math.max(...requests.map((r) => r.finished))
  const round1 = (x: number) => Math.round(x * 10) / 10
  return {
    requests, steps, need,
    ttftMean: round1(ttft.reduce((a, b) => a + b, 0) / ttft.length),
    ttftWorst: round1(Math.max(...ttft)),
    itlMean: round1(gaps.reduce((a, b) => a + b, 0) / gaps.length),
    itlWorst: round1(Math.max(...gaps)),
    tokensPerSecond: Math.round((requests.reduce((a, r) => a + r.output, 0) * 1000) / (last - first)),
    largestBatch: Math.max(...steps.map((s) => s.running)),
    peakQueue: Math.max(...steps.map((s) => s.queue)),
    fitInCache: Math.floor(kvBlocks / need),
    rejected: 0,
    /** Share of batch slots holding a request, averaged over the run's time. */
    slotUse: Math.round((steps.reduce((a, s) => a + s.running * s.ms, 0) / (maxBatch * (last - first))) * 100),
    longestStep: round1(Math.max(...steps.map((s) => s.ms))),
  }
}

export function servingSetup(params: Params): ServingSetup {
  return {
    scheduling: p(params, 'scheduling', 'continuous') as Scheduling,
    rate: Number(p(params, 'rate', 8)),
    prompt: Number(p(params, 'prompt', 512)),
    maxBatch: Number(p(params, 'batch', 8)),
    kvBlocks: Number(p(params, 'kv', 512)),
    chunk: Number(p(params, 'chunk', 0)),
    lengths: p(params, 'lengths', 'same') as Lengths,
  }
}

const runs = new Map<string, ReturnType<typeof serve>>()
function run(params: Params) {
  const setup = servingSetup(params), key = JSON.stringify(setup)
  if (!runs.has(key)) runs.set(key, serve(setup))
  return runs.get(key)!
}

/**
 * One engine step a cycle, in model order: arrivals join the queue, the scheduler admits, the GPU runs the step
 * (prefill in orange, decode in green), the KV cache fills and frees, and tokens stream back to the clients.
 */
export function servingCycle(round: number, ctx: SimContext) {
  const result = run(ctx.params), setup = servingSetup(ctx.params)
  if (!result.steps.length) {
    ctx.emit({ hops: ['clients', 'queue', 'scheduler'], color: COLORS.request, tag: 'req', dropAt: 2, dropTag: 'too long for KV cache' })
    ctx.log('scheduler', `refused: a ${setup.prompt}-token prompt needs ${result.need} blocks; the cache has ${setup.kvBlocks}`, 'err')
    return 3
  }
  const step = result.steps[round % result.steps.length]
  const t = (ms: number) => `${(ms / 1000).toFixed(3)} s`
  for (const id of step.admitted) {
    ctx.emit({ hops: ['clients', 'queue', 'scheduler'], color: COLORS.request, tag: `req ${id + 1}` })
    ctx.emit({ hops: ['scheduler', 'kv'], color: COLORS.write, tag: `${result.need} blocks`, delay: 0.6 })
  }
  const chunked = (setup.chunk ?? 0) > 0
  if (step.prefillTokens) ctx.emit({ hops: ['scheduler', 'gpu'], color: COLORS.miss, tag: `${chunked ? 'chunk' : 'prefill'} ${step.prefillTokens} tok`, delay: 0.9 })
  if (step.decoding) ctx.emit({ hops: ['scheduler', 'gpu'], color: COLORS.hit, tag: `decode x${step.decoding}`, delay: 0.9 })
  ctx.emit({ hops: ['gpu', 'kv'], color: COLORS.sync, tag: 'read/write K, V', delay: 1.6, back: true, backColor: COLORS.sync })
  ctx.emit({ hops: ['gpu', 'scheduler', 'clients'], color: COLORS.hit, tag: `${step.firsts.length + step.decoding} tokens`, reply: true, delay: 2.4 })
  for (const id of step.finished) ctx.emit({ hops: ['scheduler', 'kv'], color: COLORS.sync, tag: `free req ${id + 1}`, delay: 2.6 })
  ctx.log('gpu', `[${t(step.start)}] step ${step.ms.toFixed(1)} ms: prefill ${step.prefillTokens} tokens (${step.firsts.length} first token${step.firsts.length === 1 ? '' : 's'}), decode ${step.decoding} sequences`, step.prefillTokens ? 'warn' : 'ok')
  if (step.admitted.length) ctx.log('scheduler', `[${t(step.start)}] admit ${step.admitted.map((id) => `req ${id + 1}`).join(', ')}; queue ${step.queue}`, 'info')
  if (step.finished.length) ctx.log('clients', `[${t(step.start + step.ms)}] done: ${step.finished.map((id) => `req ${id + 1}`).join(', ')}`, 'ok')
  ctx.log('kv', `blocks in use ${step.blocksUsed} of ${setup.kvBlocks}`, step.blocksUsed + result.need > setup.kvBlocks ? 'warn' : 'info')
  return 3.2
}

export function servingStats(ctx: SimContext): Stat[] {
  const r = run(ctx.params)
  return [
    { node: 'clients', label: 'TTFT mean', value: `${r.ttftMean} ms`, num: r.ttftMean },
    { node: 'clients', label: 'TTFT worst', value: `${r.ttftWorst} ms`, num: r.ttftWorst },
    { node: 'gpu', label: 'ITL mean', value: `${r.itlMean} ms`, num: r.itlMean },
    { node: 'gpu', label: 'ITL worst', value: `${r.itlWorst} ms`, num: r.itlWorst },
    { node: 'gpu', label: 'Output tokens / s', value: String(r.tokensPerSecond), num: r.tokensPerSecond },
    { node: 'scheduler', label: 'Largest batch', value: String(r.largestBatch), num: r.largestBatch },
    { node: 'queue', label: 'Peak queue', value: String(r.peakQueue), num: r.peakQueue, tone: r.peakQueue > 4 ? 'bad' : 'good' },
    { node: 'kv', label: 'Requests that fit', value: String(r.fitInCache), num: r.fitInCache },
    { node: 'queue', label: 'Rejected', value: String(r.rejected), num: r.rejected, tone: r.rejected ? 'bad' : 'good' },
  ]
}

export function servingConfig(ctx: SimContext): ConfigFile[] {
  const r = run(ctx.params), s = servingSetup(ctx.params)
  return [
    { node: 'scheduler', path: 'workload and engine (teaching model)', text: `requests: ${REQUESTS}, one every ${(1000 / s.rate).toFixed(0)} ms (${s.rate}/s)\nprompt: ${s.prompt} tokens, output: ${s.lengths === 'mixed' ? `${MIXED_OUTPUTS.join(', ')} tokens, cycled (mean ${OUTPUT_TOKENS})` : `${OUTPUT_TOKENS} tokens`}\nscheduling: ${s.scheduling}, max batch: ${s.maxBatch}${s.chunk ? `, token budget per step: ${s.chunk} (chunked prefill)` : ''}\nstep ms = ${STEP_MS} + ${PREFILL_MS_PER_TOKEN} x prompt tokens + ${DECODE_MS_PER_SEQ} x decoding sequences` },
    { node: 'gpu', path: 'first steps', text: r.steps.slice(0, 12).map((st) => `${st.start.toFixed(0).padStart(6)} ms  ${st.ms.toFixed(1).padStart(6)} ms  prefill ${String(st.prefillTokens).padStart(5)}  decode ${String(st.decoding).padStart(2)}  queue ${st.queue}`).join('\n') },
    { node: 'kv', path: 'KV cache', text: `block = ${BLOCK_TOKENS} tokens\none request reserves ceil((${s.prompt} + ${maxOutput(s.lengths)}) / ${BLOCK_TOKENS}) = ${r.need} blocks\n${s.kvBlocks} blocks hold ${r.fitInCache} requests` },
  ]
}

/** The batching lesson reads the same engine through the numbers batching changes: slot use, stalls and waits. */
export function batchingStats(ctx: SimContext): Stat[] {
  const r = run(ctx.params)
  return [
    { node: 'clients', label: 'TTFT mean', value: `${r.ttftMean} ms`, num: r.ttftMean },
    { node: 'clients', label: 'TTFT worst', value: `${r.ttftWorst} ms`, num: r.ttftWorst },
    { node: 'gpu', label: 'ITL mean', value: `${r.itlMean} ms`, num: r.itlMean },
    { node: 'gpu', label: 'ITL worst', value: `${r.itlWorst} ms`, num: r.itlWorst, tone: r.itlWorst > 30 ? 'bad' : 'good' },
    { node: 'gpu', label: 'Longest step', value: `${r.longestStep} ms`, num: r.longestStep },
    { node: 'gpu', label: 'Output tokens / s', value: String(r.tokensPerSecond), num: r.tokensPerSecond },
    { node: 'scheduler', label: 'Slots in use', value: `${r.slotUse}%`, num: r.slotUse },
    { node: 'queue', label: 'Peak queue', value: String(r.peakQueue), num: r.peakQueue, tone: r.peakQueue > 4 ? 'bad' : 'good' },
  ]
}
