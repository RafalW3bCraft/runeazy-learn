import { describe, expect, it } from 'vitest'
import {
  CARD_REACH,
  LEADER_MAX,
  cardBoxAt,
  cardLeader,
  distanceTo,
  inside,
  labelBox,
  overlaps,
  placeCard,
  placeLabels,
  placeList,
  placeNote,
  segLength,
  segmentHitsRect,
  segmentsCross,
  type Floor,
  type Rect,
} from '@runeazy/learn-engine/lib/placement'

const area: Rect = { x: 0, y: 36, w: 960, h: 580 }
const part = (x: number, y: number, w = 110, h = 130): Rect => ({ x, y, w, h })

describe('geometry', () => {
  it('tells overlapping boxes, insides, distances and crossings', () => {
    expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 })).toBe(true)
    expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 })).toBe(false)
    expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 12, y: 0, w: 5, h: 5 }, 4)).toBe(true)
    expect(inside({ x: 1, y: 1, w: 2, h: 2 }, { x: 0, y: 0, w: 4, h: 4 })).toBe(true)
    expect(distanceTo({ x: 13, y: 14 }, { x: 0, y: 0, w: 10, h: 10 })).toBe(5)
    expect(segmentsCross({ a: { x: 0, y: 0 }, b: { x: 10, y: 10 } }, { a: { x: 0, y: 10 }, b: { x: 10, y: 0 } })).toBe(true)
    expect(segmentsCross({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }, { a: { x: 10, y: 0 }, b: { x: 10, y: 10 } })).toBe(false)
    expect(segmentHitsRect({ a: { x: -5, y: 5 }, b: { x: 15, y: 5 } }, { x: 0, y: 0, w: 10, h: 10 })).toBe(true)
    expect(segmentHitsRect({ a: { x: -5, y: 20 }, b: { x: 15, y: 20 } }, { x: 0, y: 0, w: 10, h: 10 })).toBe(false)
  })
})

describe('part labels', () => {
  it('puts each label above its part when there is room, with its leader ending on the part', () => {
    const parts = [part(100, 200), part(500, 300)]
    const plan = placeLabels(
      parts.map((p, i) => ({ id: `p${i}`, part: p, w: 150, h: 60 })),
      parts,
      area,
    )
    expect(plan.mode).toBe('labels')
    for (const [i, p] of parts.entries()) {
      const place = plan.places[`p${i}`]
      expect(place.side).toBe('above')
      expect(bottom(place.box)).toBeLessThanOrEqual(p.y)
      expect(place.anchor.y).toBe(p.y)
    }
  })

  it('goes right, left or upper left when above is taken, and never over a part, a label or out of the area', () => {
    // A part right under the top edge of the area: nothing fits above it.
    const parts = [part(300, 40), part(300, 260), part(520, 140)]
    const plan = placeLabels(
      parts.map((p, i) => ({ id: `p${i}`, part: p, w: 160, h: 66 })),
      parts,
      area,
    )
    expect(plan.mode).toBe('labels')
    expect(plan.places.p0.side).not.toBe('above')
    const boxes = Object.values(plan.places).map((p) => p.box)
    for (const b of boxes) {
      expect(inside(b, area)).toBe(true)
      for (const p of parts) expect(overlaps(b, p)).toBe(false)
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i], boxes[j])).toBe(false)
  })

  it('falls back to balloons with more than six parts, on a phone, or when a label finds no room', () => {
    const many = Array.from({ length: 7 }, (_, i) => part(i * 130, 300, 100, 100))
    expect(placeLabels(many.map((p, i) => ({ id: `${i}`, part: p, w: 90, h: 30 })), many, area).reason).toBe('crowded')
    const one = [part(400, 300)]
    expect(placeLabels([{ id: 'a', part: one[0], w: 120, h: 40 }], one, area, { phone: true }).mode).toBe('balloons')
    // A label wider than the area.
    expect(placeLabels([{ id: 'a', part: one[0], w: 2000, h: 40 }], one, area).reason).toBe('no-room')
  })

  it('keeps out of the boxes it is told to, and keeps a side it had when it still fits', () => {
    const parts = [part(400, 300)]
    const above = labelBox(parts[0], 'above', 150, 60).box
    const plan = placeLabels([{ id: 'a', part: parts[0], w: 150, h: 60 }], parts, area, { keepOut: [above] })
    expect(plan.places.a.side).not.toBe('above')
    const kept = placeLabels([{ id: 'a', part: parts[0], w: 150, h: 60 }], parts, area, { prefer: { a: 'left' } })
    expect(kept.places.a.side).toBe('left')
  })

  it('places Load Balancer at 1280 x 720: five parts, five labels', () => {
    // The parts as the camera rectangle of 1280 x 720 shows them (0, 124, 860, 428 in the window; stage 0, 92).
    const cam = { x: 0, y: 32, w: 860, h: 428 }
    const lb = [part(110, 160, 90, 70), part(250, 230, 100, 60), part(400, 270, 70, 80), part(530, 190, 70, 80), part(270, 340, 70, 80)]
    const plan = placeLabels(
      lb.map((p, i) => ({ id: `${i}`, part: p, w: 150, h: i === 1 ? 92 : 64 })),
      lb,
      cam,
    )
    expect(plan.mode).toBe('labels')
  })
})

describe('the narration card', () => {
  const floor = (extra: Partial<Floor> = {}): Floor => ({ area: { x: 0, y: 96, w: 960, h: 520 }, parts: [], boxes: [], wires: [], leaders: [], ...extra })

  it('sits beside its message, within 48 px, for the whole trip', () => {
    const path = [
      { x: 400, y: 300 },
      { x: 450, y: 330 },
      { x: 500, y: 360 },
    ]
    const place = placeCard(path, 244, 110, floor())
    expect(place.kind).toBe('side')
    for (const p of path) {
      const box = cardBoxAt(place, p, 244, 110)!
      expect(distanceTo(p, box)).toBeLessThanOrEqual(CARD_REACH)
    }
  })

  it('takes the first free side: right when a part stands on its left', () => {
    const at = { x: 400, y: 300 }
    const place = placeCard([at], 244, 110, floor({ parts: [{ x: 100, y: 200, w: 270, h: 200 }] }))
    expect(place.kind).toBe('side')
    if (place.kind === 'side') expect(place.side).toBe('right')
  })

  it('goes to free floor with a short leader when no side is free, and folds when nothing is', () => {
    const at = { x: 480, y: 360 }
    // Boxes hugging the message on every side, leaving floor further out.
    const ring: Rect[] = [
      { x: at.x - 40, y: at.y - 40, w: 30, h: 80 },
      { x: at.x + 10, y: at.y - 40, w: 30, h: 80 },
      { x: at.x - 10, y: at.y - 40, w: 20, h: 30 },
      { x: at.x - 10, y: at.y + 10, w: 20, h: 30 },
    ]
    const place = placeCard([at], 160, 70, floor({ boxes: ring }))
    expect(place.kind).toBe('floor')
    if (place.kind === 'floor') {
      const leader = cardLeader(place.box, at)
      expect(segLength(leader)).toBeLessThanOrEqual(LEADER_MAX)
      for (const r of ring) expect(overlaps(place.box, r)).toBe(false)
    }
    // A card larger than the stage cannot go anywhere.
    expect(placeCard([at], 2000, 2000, floor()).kind).toBe('fold')
  })

  it('never draws a floor leader across a wire', () => {
    const at = { x: 480, y: 360 }
    const walls: Rect[] = [{ x: at.x - 60, y: at.y - 60, w: 120, h: 50 }, { x: at.x - 60, y: at.y + 10, w: 120, h: 50 }, { x: at.x - 60, y: at.y - 10, w: 40, h: 20 }, { x: at.x + 20, y: at.y - 10, w: 40, h: 20 }]
    // Wires all round the message at 40 px: every leader would cross one.
    const wires = Array.from({ length: 16 }, (_, k) => {
      const a = ((k + 0.5) / 16) * Math.PI * 2
      const b = ((k + 1.5) / 16) * Math.PI * 2
      return { a: { x: at.x + 40 * Math.cos(a), y: at.y + 40 * Math.sin(a) }, b: { x: at.x + 40 * Math.cos(b), y: at.y + 40 * Math.sin(b) } }
    })
    expect(placeCard([at], 160, 70, floor({ boxes: walls, wires })).kind).toBe('fold')
  })
})

describe('notes and the part list', () => {
  const floor: Floor = { area: { x: 0, y: 96, w: 960, h: 520 }, parts: [], boxes: [], wires: [], leaders: [] }

  it('puts a note near its part with a leader of 96 px or less', () => {
    const p = part(500, 400, 90, 110)
    const note = placeNote(p, 170, 26, { ...floor, parts: [p] })!
    expect(note).not.toBeNull()
    expect(segLength(note.leader)).toBeLessThanOrEqual(LEADER_MAX)
    expect(overlaps(note.box, p)).toBe(false)
    expect(inside(note.box, floor.area)).toBe(true)
  })

  it('gives up on a note with no room rather than covering something', () => {
    const p = part(10, 100, 940, 510)
    expect(placeNote(p, 170, 26, { ...floor, parts: [p] })).toBeNull()
  })

  it('puts the part list in a free corner', () => {
    const cam = { x: 0, y: 36, w: 960, h: 580 }
    const box = placeList(300, 80, cam, [{ x: 0, y: 500, w: 200, h: 116 }])!
    expect(box.x).toBeGreaterThan(400)
    expect(placeList(300, 80, cam, [cam])).toBeNull()
  })
})

function bottom(r: Rect) {
  return r.y + r.h
}
