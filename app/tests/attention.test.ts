import { describe, expect, it } from 'vitest'
import { D_K, K, Q, TOKENS, V, attentionMatrix, attentionRow, scoreCells } from '@runeazy/learn-engine/sim/scenarios/attention'

/** softmax(q·k / √d_k) V written out the slow, obvious way, to check the model against. */
function reference(query: number, causal: boolean, scale: boolean) {
  const scores = K.map((k, key) => (causal && key > query ? -Infinity : Q[query].reduce((s, x, i) => s + x * k[i], 0) / (scale ? Math.sqrt(D_K) : 1)))
  const exps = scores.map(Math.exp)
  const sum = exps.reduce((a, b) => a + b, 0)
  const weights = exps.map((e) => e / sum)
  return { weights, output: [0, 1].map((d) => weights.reduce((s, w, key) => s + w * V[key][d], 0)) }
}

describe('Transformers and attention: one head of scaled dot-product attention', () => {
  const cases = TOKENS.flatMap((_, query) => [true, false].flatMap((causal) => [true, false].map((scale) => ({ query, causal, scale }))))

  it('agrees with softmax(QKᵀ/√d_k)V computed directly, for every query, mask and scaling', () => {
    for (const { query, causal, scale } of cases) {
      const row = attentionRow(query, causal, scale), ref = reference(query, causal, scale)
      row.weights.forEach((w, key) => expect(w, `${query} ${causal} ${scale} ${key}`).toBeCloseTo(ref.weights[key], 12))
      row.output.forEach((x, d) => expect(x).toBeCloseTo(ref.output[d], 12))
    }
  })

  it('gives weights that are positive where visible, exactly 0 where masked, and add up to 1', () => {
    for (const { query, causal, scale } of cases) {
      const row = attentionRow(query, causal, scale)
      expect(row.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
      row.weights.forEach((w, key) => (row.masked[key] ? expect(w).toBe(0) : expect(w).toBeGreaterThan(0)))
      expect(row.masked.filter(Boolean)).toHaveLength(causal ? TOKENS.length - 1 - query : 0)
    }
    // The first token, masked, can only attend to itself.
    expect(attentionRow(0, true, true).weights).toEqual([1, 0, 0, 0])
  })

  it('sharpens without scaling: the same order, more weight on the top key', () => {
    for (let query = 1; query < TOKENS.length; query++) {
      const scaled = attentionRow(query, true, true), raw = attentionRow(query, true, false)
      const top = scaled.weights.indexOf(Math.max(...scaled.weights))
      expect(raw.weights.indexOf(Math.max(...raw.weights))).toBe(top)
      expect(raw.weights[top]).toBeGreaterThanOrEqual(scaled.weights[top])
    }
  })

  it('builds the matrix from the same rows, and counts n x n scores per head', () => {
    const m = attentionMatrix(true, true)
    m.forEach((row, query) => expect(row).toEqual(attentionRow(query, true, true)))
    expect(scoreCells(1024)).toBe(1_048_576)
    expect(scoreCells(2048) / scoreCells(1024)).toBe(4)
    expect(scoreCells(1024, 8)).toBe(8 * 1_048_576)
  })
})
