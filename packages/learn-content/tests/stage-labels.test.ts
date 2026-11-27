import { describe, expect, it } from 'vitest'
import { moveX, splitValue, tracePoints, TRACE_SECONDS } from '@runeazy/learn-engine/lib/labels'
import { kindOfLinear } from '@runeazy/learn-engine/PacketTags'
import { lessons } from '@runeazy/learn-content/lessons'

describe('a part label shows its numbers (DESIGN.md 8)', () => {
  it('splits a value into the number in 20 px mono and the rest after it', () => {
    expect(splitValue('79%')).toEqual({ n: '79', rest: '%', words: false })
    expect(splitValue('36 / 40')).toEqual({ n: '36', rest: '/ 40', words: false })
    expect(splitValue('0.8')).toEqual({ n: '0.8', rest: '', words: false })
    expect(splitValue('1,204 ms')).toEqual({ n: '1,204', rest: 'ms', words: false })
    expect(splitValue('connected')).toEqual({ n: 'connected', rest: '', words: true })
  })

  it('draws the last 30 s as a trace, newest at the right edge, scaled from zero', () => {
    expect(tracePoints([], 48, 18)).toBe('')
    expect(tracePoints([3], 48, 18)).toBe('')
    const pts = tracePoints([0, 10], 48, 18)
      .split(' ')
      .map((p) => p.split(',').map(Number))
    expect(pts).toHaveLength(2)
    expect(pts[1][0]).toBe(48)
    expect(pts[0][1]).toBeGreaterThan(pts[1][1]) // 10 is higher up than 0
    // A minute of history: only the last 30 s (60 samples at 2 a second) are drawn, from the left edge.
    const long = tracePoints(Array.from({ length: 120 }, (_, i) => i), 48, 18).split(' ')
    expect(long).toHaveLength(60)
    expect(Number(long[0].split(',')[0])).toBe(0)
  })

  it('marks the moment of the last move on the trace, and not when it is older than the trace', () => {
    expect(moveX(100, 100, 48)).toBe(48)
    expect(moveX(100 - TRACE_SECONDS / 2, 100, 48)).toBe(24)
    expect(moveX(100 - TRACE_SECONDS - 1, 100, 48)).toBeNull()
    expect(moveX(undefined, 100, 48)).toBeNull()
    expect(moveX(101, 100, 48)).toBeNull()
  })
})

describe('the live system draws its messages as the five shapes (DESIGN.md 5)', () => {
  // The simulation sends colours in linear light, as Three.js expects them.
  const linear = (hex: string) => {
    const n = parseInt(hex.slice(1), 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255) ** 2.2) as [number, number, number]
  }

  it('maps the legend colours of Caching to request, answer, slow path and background work', () => {
    const legend = lessons.find((l) => l.meta.id === 'caching')!.scene.sim!.legend!
    expect(legend.map((item) => kindOfLinear(...linear(item.color)))).toEqual(['request', 'answer', 'slow', 'background'])
  })

  it('gives every legend colour of every topic a kind', () => {
    for (const l of lessons)
      for (const item of l.scene.sim?.legend ?? []) expect(['request', 'answer', 'slow', 'background', 'failed'], `${l.meta.id}: ${item.label}`).toContain(kindOfLinear(...linear(item.color)))
  })
})
