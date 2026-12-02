import { describe, expect, it } from 'vitest'
import { BLOCK_TOKENS, OUTPUT_TOKENS, REQUESTS, blocksFor, serve, stepMs, type ServingSetup } from '@runeazy/learn-engine/sim/scenarios/serving'

const base: ServingSetup = { scheduling: 'continuous', rate: 8, prompt: 512, maxBatch: 8, kvBlocks: 512 }
const setups: ServingSetup[] = [
  base, { ...base, scheduling: 'static' }, { ...base, maxBatch: 16 }, { ...base, kvBlocks: 160 }, { ...base, prompt: 2048, kvBlocks: 2048 },
  { ...base, rate: 30 }, { ...base, rate: 2, maxBatch: 1 }, { ...base, scheduling: 'static', rate: 30, maxBatch: 32, kvBlocks: 2048 },
]

describe('Model serving: an engine that runs prefill and decode in steps', () => {
  it('gives every request exactly its output, in increasing time, after it arrived', () => {
    for (const setup of setups) {
      const run = serve(setup)
      for (const r of run.requests) {
        expect(r.tokenTimes, JSON.stringify(setup)).toHaveLength(OUTPUT_TOKENS)
        expect(r.admitted).toBeGreaterThanOrEqual(r.arrival)
        expect(r.firstToken).toBeGreaterThan(r.admitted)
        r.tokenTimes.forEach((t, i) => i && expect(t).toBeGreaterThan(r.tokenTimes[i - 1]))
        expect(r.finished).toBe(r.tokenTimes[OUTPUT_TOKENS - 1])
      }
    }
  })

  it('never runs more requests than the batch limit or the KV cache allows', () => {
    for (const setup of setups) {
      const run = serve(setup)
      for (const step of run.steps) {
        expect(step.admitted.length + step.decoding, JSON.stringify(setup)).toBeLessThanOrEqual(setup.maxBatch)
        expect(step.blocksUsed).toBeLessThanOrEqual(setup.kvBlocks)
      }
      expect(run.largestBatch).toBeLessThanOrEqual(Math.min(setup.maxBatch, Math.floor(setup.kvBlocks / blocksFor(setup.prompt))))
    }
  })

  it('times each step from what it does: prefill tokens and decoding sequences', () => {
    for (const step of serve(base).steps) expect(step.ms).toBeCloseTo(stepMs(step.prefillTokens, step.decoding), 9)
    // The worst gap between tokens is a decode step that also prefilled someone else's prompt.
    const long = serve({ ...base, prompt: 2048, kvBlocks: 2048 })
    expect(long.itlWorst).toBeCloseTo(stepMs(2048, 7), 1)
  })

  it('admits between steps with continuous batching, only into an empty batch with static batching', () => {
    const stat = serve({ ...base, scheduling: 'static' })
    for (const [i, step] of stat.steps.entries()) if (step.admitted.length) expect(step.decoding, `static step ${i}`).toBe(0)
    const cont = serve(base)
    expect(cont.steps.some((step) => step.admitted.length && step.decoding)).toBe(true)
    expect(cont.ttftWorst).toBeLessThan(stat.ttftWorst)
  })

  it('refuses a prompt that cannot fit even in an empty cache, instead of waiting forever', () => {
    const tooLong = serve({ ...base, prompt: 4096, kvBlocks: 256 })
    expect(blocksFor(4096)).toBe(Math.ceil((4096 + OUTPUT_TOKENS) / BLOCK_TOKENS))
    expect(tooLong).toMatchObject({ rejected: REQUESTS, steps: [] })
  })

  it('is deterministic', () => {
    expect(serve(base).steps).toEqual(serve(base).steps)
  })
})
