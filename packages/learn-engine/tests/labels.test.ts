import { describe, expect, it } from 'vitest'
import { CARD_ROWS, ROWS_AT_FIT, spread, stillOverlapping, type LabelBox } from '@runeazy/learn-engine/lib/labels'

/** The cards over the parts of the live system keep out of each other's way. */
const overlap = (a: LabelBox, b: LabelBox) => {
  const x = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2)
  const y = Math.min(a.y, b.y) - Math.max(a.y - a.h, b.y - b.h)
  return x > 0.5 && y > 0.5
}
const placed = (boxes: LabelBox[], moved: { dx: number; dy: number }[]) => boxes.map((b, i) => ({ ...b, x: b.x + moved[i].dx, y: b.y + moved[i].dy }))
const anyOverlap = (boxes: LabelBox[]) => boxes.some((a, i) => boxes.some((b, j) => j > i && overlap(a, b)))

describe('labels step apart', () => {
  it('leaves labels alone when none covers another', () => {
    const boxes = [
      { x: 100, y: 100, w: 120, h: 40 },
      { x: 300, y: 100, w: 120, h: 40 },
      { x: 100, y: 200, w: 120, h: 40 },
    ]
    expect(spread(boxes)).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
    ])
  })

  it('moves two that overlap sideways by the same amount, in opposite directions', () => {
    const boxes = [
      { x: 100, y: 100, w: 120, h: 80 },
      { x: 200, y: 110, w: 120, h: 80 },
    ]
    const moved = spread(boxes)
    expect(anyOverlap(placed(boxes, moved))).toBe(false)
    expect(moved[0].dx).toBeLessThan(0)
    expect(moved[1].dx).toBeCloseTo(-moved[0].dx)
    expect(moved[0].dy).toBe(0)
    expect(moved[1].dy).toBe(0)
  })

  it('moves the upper one up when the two stand one above the other, and never moves a label down', () => {
    const boxes = [
      { x: 200, y: 180, w: 160, h: 60 },
      { x: 205, y: 150, w: 160, h: 60 },
    ]
    const moved = spread(boxes)
    expect(anyOverlap(placed(boxes, moved))).toBe(false)
    expect(moved[0]).toEqual({ dx: 0, dy: 0 })
    expect(moved[1].dy).toBeLessThan(0)
  })

  it('clears a crowded group and keeps every label inside the stage', () => {
    const boxes: LabelBox[] = []
    for (let i = 0; i < 7; i++) boxes.push({ x: 180 + (i % 3) * 130, y: 220 + Math.floor(i / 3) * 70 + (i % 2) * 20, w: 170, h: 64 })
    const bounds = { top: 100, left: 6, right: 894 }
    const moved = spread(boxes, bounds)
    const out = placed(boxes, moved)
    expect(anyOverlap(out)).toBe(false)
    for (const b of out) {
      expect(b.y - b.h).toBeGreaterThanOrEqual(bounds.top - 0.5)
      expect(b.x - b.w / 2).toBeGreaterThanOrEqual(bounds.left - 0.5)
      expect(b.x + b.w / 2).toBeLessThanOrEqual(bounds.right + 0.5)
    }
  })

  it('keeps a label next to its part: it never travels far', () => {
    const boxes = Array.from({ length: 6 }, () => ({ x: 300, y: 300, w: 180, h: 70 }))
    for (const m of spread(boxes)) {
      expect(Math.abs(m.dx)).toBeLessThanOrEqual(110)
      expect(Math.abs(m.dy)).toBeLessThanOrEqual(110)
    }
  })

  it('gives the same answer every time, so labels do not jitter', () => {
    const boxes = [
      { x: 100, y: 100, w: 150, h: 60 },
      { x: 180, y: 120, w: 150, h: 60 },
      { x: 150, y: 170, w: 150, h: 90 },
    ]
    expect(spread(boxes)).toEqual(spread(boxes))
  })

  it('a card shows three numbers before it folds the rest away, fewer on a crowded stage', () => {
    expect(CARD_ROWS).toBe(3)
    expect([ROWS_AT_FIT[0], ROWS_AT_FIT[1], ROWS_AT_FIT[2]]).toEqual([3, 1, 0])
  })

  it('tells when cards still cover each other, so they can show fewer numbers', () => {
    const none = (n: number) => Array.from({ length: n }, () => ({ dx: 0, dy: 0 }))
    const apart = [
      { x: 100, y: 100, w: 120, h: 40 },
      { x: 300, y: 100, w: 120, h: 40 },
    ]
    expect(stillOverlapping(apart, none(2))).toBe(0)
    // Too many cards on too little stage: even after stepping apart, some still cover others.
    const crowd = Array.from({ length: 6 }, (_, i) => ({ x: 200 + i * 10, y: 200, w: 200, h: 90 }))
    expect(stillOverlapping(crowd, spread(crowd, { top: 150, left: 0, right: 420 }))).toBeGreaterThan(0)
    // A negative slack asks for a margin: cards that only just touch count as covering.
    expect(stillOverlapping([{ x: 100, y: 100, w: 100, h: 40 }, { x: 204, y: 100, w: 100, h: 40 }], none(2), -8)).toBe(1)
  })
})
