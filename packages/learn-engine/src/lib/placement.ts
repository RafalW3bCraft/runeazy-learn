/**
 * The placement pass of the stage (DESIGN.md 8 and 12.5): where part labels, the narration card and notes go, so
 * that none lies over a part or over another, all stay inside the rectangle they may use, every card is within
 * 48 px of its message and every leader is 96 px or shorter and crosses no part, wire or other leader. When
 * nothing fits, labels give way to numbered balloons and the card folds to a balloon.
 *
 * Pure: boxes in, places out, in CSS pixels of the stage (x right, y down). The stage runs it when the camera comes
 * to rest and after a resize, never on every frame.
 */

/** A rectangle: its left, top, width and height. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
export interface Pt {
  x: number
  y: number
}
/** A straight line from a to b: a wire between two parts, or a leader. */
export interface Seg {
  a: Pt
  b: Pt
}

/** The most labels a stage takes before its parts get numbered balloons instead (DESIGN.md 8). */
export const MAX_LABELS = 6
/** The narration card is never further than this from its message. */
export const CARD_REACH = 48
/** The longest leader. */
export const LEADER_MAX = 96
/** Room kept between two things that must not touch. */
const GAP = 4

/** Length of the leader each label side draws (stage.css .pl and the package's sheet): above 12 px, beside 14 px, upper left 10 px each way. */
export const LABEL_LEAD = { above: 12, side: 14, upleft: 10 } as const
/** How far the card's own short leader puts it from its message (stage.css .ncard): beside 28 px, above or below 22 px. */
export const CARD_LEAD = { side: 28, end: 22 } as const

export const right = (r: Rect) => r.x + r.w
export const bottom = (r: Rect) => r.y + r.h

/** Do two rectangles overlap, with `gap` of room asked for between them? */
export function overlaps(a: Rect, b: Rect, gap = 0): boolean {
  return a.x < right(b) + gap && b.x < right(a) + gap && a.y < bottom(b) + gap && b.y < bottom(a) + gap
}

/** Is `inner` wholly inside `outer`? */
export function inside(inner: Rect, outer: Rect): boolean {
  return inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && right(inner) <= right(outer) + 0.5 && bottom(inner) <= bottom(outer) + 0.5
}

/** The shortest distance from a point to a rectangle (0 inside it). */
export function distanceTo(p: Pt, r: Rect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - right(r))
  const dy = Math.max(r.y - p.y, 0, p.y - bottom(r))
  return Math.hypot(dx, dy)
}

/** The point of a rectangle nearest to `p`. */
export function nearestOn(r: Rect, p: Pt): Pt {
  return { x: Math.min(Math.max(p.x, r.x), right(r)), y: Math.min(Math.max(p.y, r.y), bottom(r)) }
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

/** Do two segments cross each other inside both (touching at an end does not count)? */
export function segmentsCross(s: Seg, t: Seg): boolean {
  const d1 = cross(t.a, t.b, s.a)
  const d2 = cross(t.a, t.b, s.b)
  const d3 = cross(s.a, s.b, t.a)
  const d4 = cross(s.a, s.b, t.b)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/** Does a segment pass through a rectangle (its ends may touch the edge)? */
export function segmentHitsRect(s: Seg, r: Rect, shrink = 1): boolean {
  const box = { x: r.x + shrink, y: r.y + shrink, w: r.w - 2 * shrink, h: r.h - 2 * shrink }
  if (box.w <= 0 || box.h <= 0) return false
  const within = (p: Pt) => p.x > box.x && p.x < right(box) && p.y > box.y && p.y < bottom(box)
  if (within(s.a) || within(s.b)) return true
  const c = [
    { x: box.x, y: box.y },
    { x: right(box), y: box.y },
    { x: right(box), y: bottom(box) },
    { x: box.x, y: bottom(box) },
  ]
  return c.some((p, i) => segmentsCross(s, { a: p, b: c[(i + 1) % 4] }))
}

export const segLength = (s: Seg) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y)

// ─────────────────────────────────────────────────────────────── labels ──

export type LabelSide = 'above' | 'right' | 'left' | 'upleft'
export const LABEL_SIDES: readonly LabelSide[] = ['above', 'right', 'left', 'upleft']

/** A label asking for a place: the box of its part on screen and its own size. */
export interface LabelAsk {
  id: string
  part: Rect
  w: number
  h: number
}

/** Where a label goes: its side, its box, and the point on its part its leader ends at. */
export interface LabelPlace {
  side: LabelSide
  box: Rect
  anchor: Pt
}

/**
 * The label's box on one side of its part. `slide` moves it along that side (sideways above, up or down beside) while
 * its leader still ends on the part.
 */
export function labelBox(part: Rect, side: LabelSide, w: number, h: number, slide = 0): LabelPlace {
  const cx = part.x + part.w / 2
  const cy = part.y + part.h / 2
  switch (side) {
    case 'above': {
      const anchor = { x: cx, y: part.y }
      return { side, anchor, box: { x: cx - w / 2 + slide, y: part.y - LABEL_LEAD.above - h, w, h } }
    }
    case 'right': {
      const anchor = { x: right(part), y: cy }
      return { side, anchor, box: { x: anchor.x + LABEL_LEAD.side, y: cy - h / 2 + slide, w, h } }
    }
    case 'left': {
      const anchor = { x: part.x, y: cy }
      return { side, anchor, box: { x: anchor.x - LABEL_LEAD.side - w, y: cy - h / 2 + slide, w, h } }
    }
    case 'upleft': {
      const anchor = { x: part.x + part.w * 0.25, y: part.y + part.h * 0.15 }
      return { side, anchor, box: { x: anchor.x - LABEL_LEAD.upleft - w, y: anchor.y - LABEL_LEAD.upleft - h, w, h } }
    }
  }
}

/** The places a label may try, in order: each side, first where it is centred, then slid a little each way. */
export function labelCandidates(ask: LabelAsk, prefer?: LabelSide): LabelPlace[] {
  const sides = prefer ? [prefer, ...LABEL_SIDES.filter((s) => s !== prefer)] : LABEL_SIDES
  const out: LabelPlace[] = []
  for (const side of sides) {
    const slides =
      side === 'above'
        ? [0, -ask.w / 4, ask.w / 4, -(ask.w / 2 - 16), ask.w / 2 - 16]
        : side === 'upleft'
          ? [0]
          : [0, -ask.h / 3, ask.h / 3]
    for (const slide of slides) out.push(labelBox(ask.part, side, ask.w, ask.h, slide))
  }
  return out
}

export interface LabelPlan {
  /** 'labels': every part has its label placed. 'balloons': too many parts or no room; the parts get numbered balloons. */
  mode: 'labels' | 'balloons'
  places: Record<string, LabelPlace>
  /** Why the plan fell back, for the dump and the tests. */
  reason?: 'phone' | 'crowded' | 'no-room'
}

/**
 * Place every label: above its part, else to its right, its left or its upper left, whichever is free. A place is
 * rejected when it lies over any part, over a label already placed or over a box in `keepOut`, or outside `area`
 * (the camera rectangle). More than MAX_LABELS labels, a phone, or one label with no place: balloons.
 */
export function placeLabels(
  asks: readonly LabelAsk[],
  parts: readonly Rect[],
  area: Rect,
  options: { phone?: boolean; keepOut?: readonly Rect[]; prefer?: Readonly<Record<string, LabelSide>>; max?: number; wires?: readonly Seg[] } = {},
): LabelPlan {
  if (options.phone) return { mode: 'balloons', places: {}, reason: 'phone' }
  if (asks.length > (options.max ?? MAX_LABELS)) return { mode: 'balloons', places: {}, reason: 'crowded' }
  const keepOut = options.keepOut ?? []
  const free = (box: Rect) => inside(box, area) && !parts.some((p) => overlaps(box, p, 2)) && !keepOut.some((k) => overlaps(box, k, GAP))
  // A place that lies over no wire comes first: the messages travel there, and no token should pass under a label.
  const wires = options.wires ?? []
  const onWire = (box: Rect) => wires.some((w) => segmentHitsRect(w, box, -2))
  const options_ = asks.map((ask) => {
    const free_ = labelCandidates(ask, options.prefer?.[ask.id]).filter((c) => free(c.box))
    return [...free_.filter((c) => !onWire(c.box)), ...free_.filter((c) => onWire(c.box))]
  })
  if (options_.some((o) => o.length === 0)) return { mode: 'balloons', places: {}, reason: 'no-room' }

  // The most hemmed-in first, then from the top of the stage down; then, if that fails, simply from the top down.
  const byTop = asks.map((_, i) => i).sort((a, b) => asks[a].part.y - asks[b].part.y)
  const orders = [[...byTop].sort((a, b) => options_[a].length - options_[b].length), byTop]
  for (const order of orders) {
    const placed: Record<string, LabelPlace> = {}
    const boxes: Rect[] = []
    let ok = true
    for (const i of order) {
      const pick = options_[i].find((c) => !boxes.some((b) => overlaps(c.box, b, GAP)))
      if (!pick) {
        ok = false
        break
      }
      placed[asks[i].id] = pick
      boxes.push(pick.box)
    }
    if (ok) return { mode: 'labels', places: placed }
  }
  return { mode: 'balloons', places: {}, reason: 'no-room' }
}

// ───────────────────────────────────────────────────────── narration card ──

export type CardSide = 'left' | 'right' | 'above' | 'below'
export const CARD_SIDES: readonly CardSide[] = ['left', 'right', 'above', 'below']

/** What else is on the stage: what the card and the notes must keep off. */
export interface Floor {
  /** Where they may go: the stage outside the caption band and the key line. */
  area: Rect
  parts: readonly Rect[]
  /** Labels, notes, the card, the part list. */
  boxes: readonly Rect[]
  /** The wires between parts, as drawn. */
  wires: readonly Seg[]
  /** Leaders already drawn. */
  leaders: readonly Seg[]
}

export type CardPlace =
  /** Beside its message: the card's top left is the message's point plus (dx, dy), and it travels with the message. */
  | { kind: 'side'; side: CardSide; dx: number; dy: number; ay: number; lead: number }
  /** On free floor, standing still, with a leader from the card to the message. */
  | { kind: 'floor'; box: Rect }
  /** No place: a numbered balloon at the message, its sentence in the strip. */
  | { kind: 'fold' }

/** The offset of the card's top left from its message, on one side; `ay` is where along its height (left, right) or width (above, below) the leader meets it. */
export function cardOffset(side: CardSide, w: number, h: number, ay: number, lead: number = side === 'left' || side === 'right' ? CARD_LEAD.side : CARD_LEAD.end): { dx: number; dy: number } {
  switch (side) {
    case 'left':
      return { dx: -lead - w, dy: -ay * h }
    case 'right':
      return { dx: lead, dy: -ay * h }
    case 'above':
      return { dx: -ay * w, dy: -lead - h }
    case 'below':
      return { dx: -ay * w, dy: lead }
  }
}

/** The lengths of the card's own leader it tries on each side: the mock-ups' length, then a longer one, all within CARD_REACH. */
const LEADS: Record<CardSide, number[]> = { left: [CARD_LEAD.side, 42], right: [CARD_LEAD.side, 42], above: [CARD_LEAD.end, 36], below: [CARD_LEAD.end, 36] }

const AYS = [0.5, 0.22, 0.78, 0.08, 0.92]

/** The leader from a card to its message: from the card's nearest point. */
export const cardLeader = (box: Rect, at: Pt): Seg => ({ a: nearestOn(box, at), b: at })

/**
 * Place the narration card of a message that travels through the points `path` (its first point is where it is
 * now): on the first free side (left, right, above, below) for the whole trip, within CARD_REACH of the message;
 * else on free floor with a leader of at most LEADER_MAX that crosses no part, wire or other leader; else fold.
 */
export function placeCard(path: readonly Pt[], w: number, h: number, floor: Floor, prefer?: CardSide): CardPlace {
  if (!path.length) return { kind: 'fold' }
  const clear = (box: Rect) =>
    inside(box, floor.area) && !floor.parts.some((p) => overlaps(box, p, 2)) && !floor.boxes.some((b) => overlaps(box, b, GAP))
  const sides = prefer ? [prefer, ...CARD_SIDES.filter((s) => s !== prefer)] : CARD_SIDES
  for (const side of sides)
    for (const lead of LEADS[side])
      for (const ay of AYS) {
        const { dx, dy } = cardOffset(side, w, h, ay, lead)
        if (path.every((p) => clear({ x: p.x + dx, y: p.y + dy, w, h }) && distanceTo(p, { x: p.x + dx, y: p.y + dy, w, h }) <= CARD_REACH))
          return { kind: 'side', side, dx, dy, ay, lead }
      }
  // Free floor: rings around where the message is now, nearest first.
  const at = path[0]
  for (const ring of [56, 72, 88]) {
    for (let k = 0; k < 16; k++) {
      const angle = (k / 16) * Math.PI * 2
      // The card's nearest point is `ring` from the message; the card lies beyond it.
      const ex = at.x + Math.cos(angle) * ring
      const ey = at.y + Math.sin(angle) * ring
      const box = {
        x: Math.cos(angle) >= 0.3 ? ex : Math.cos(angle) <= -0.3 ? ex - w : ex - w / 2,
        y: Math.sin(angle) >= 0.3 ? ey : Math.sin(angle) <= -0.3 ? ey - h : ey - h / 2,
        w,
        h,
      }
      if (!clear(box)) continue
      const good = path.every((p) => {
        const leader = cardLeader(box, p)
        const length = segLength(leader)
        return (
          length <= LEADER_MAX &&
          !floor.parts.some((r) => segmentHitsRect(leader, r)) &&
          !floor.wires.some((w2) => segmentsCross(leader, w2)) &&
          !floor.leaders.some((l) => segmentsCross(leader, l))
        )
      })
      if (good) return { kind: 'floor', box }
    }
  }
  return { kind: 'fold' }
}

/**
 * Does a card's place still hold with its message at `at`: inside the area, off every part and box, within
 * CARD_REACH beside it, or (on free floor) with a leader of at most LEADER_MAX that crosses no part, wire or leader?
 * The stage asks this as the message travels and places the card again when it no longer holds.
 */
export function cardHolds(place: CardPlace, at: Pt, w: number, h: number, floor: Floor): boolean {
  const box = cardBoxAt(place, at, w, h)
  if (!box) return false
  if (!inside(box, floor.area) || floor.parts.some((p) => overlaps(box, p, 2)) || floor.boxes.some((b) => overlaps(box, b, GAP))) return false
  if (place.kind === 'side') return distanceTo(at, box) <= CARD_REACH
  const leader = cardLeader(box, at)
  return (
    segLength(leader) <= LEADER_MAX &&
    !floor.parts.some((r) => segmentHitsRect(leader, r)) &&
    !floor.wires.some((wire) => segmentsCross(leader, wire)) &&
    !floor.leaders.some((l) => segmentsCross(leader, l))
  )
}

/** Where the card's box is when its message is at `at`. */
export function cardBoxAt(place: CardPlace, at: Pt, w: number, h: number): Rect | null {
  if (place.kind === 'side') return { x: at.x + place.dx, y: at.y + place.dy, w, h }
  if (place.kind === 'floor') return place.box
  return null
}

// ──────────────────────────────────────────────────────────────── notes ──

/** Where a note goes: its box and its leader (from the note to its part). */
export interface NotePlace {
  box: Rect
  leader: Seg
}

/**
 * Place a note (a step's callout) near its part: a paper slip on free floor, with a leader of at most LEADER_MAX
 * from the slip to the part that crosses no other part, no wire and no other leader. Below the part first, where the
 * mock-ups put them, and off the wires; null when there is no room (the note is then left out).
 */
export function placeNote(part: Rect, w: number, h: number, floor: Floor): NotePlace | null {
  // A note also keeps off the wires: they are where the messages travel, and where the card goes with them.
  const clear = (box: Rect) =>
    inside(box, floor.area) &&
    !floor.parts.some((p) => overlaps(box, p, 2)) &&
    !floor.boxes.some((b) => overlaps(box, b, GAP)) &&
    !floor.wires.some((wire) => segmentHitsRect(wire, box, -2))
  const cx = part.x + part.w / 2
  const cy = part.y + part.h / 2
  // Directions, in order: below left, below right, left, right, below, above left, above right.
  const dirs: [number, number][] = [
    [-1, 0.6],
    [1, 0.6],
    [-1, 0],
    [1, 0],
    [0, 1],
    [-1, -0.6],
    [1, -0.6],
  ]
  for (const reach of [16, 36, 60]) {
    for (const [ux, uy] of dirs) {
      // The slip's near corner or edge, `reach` beyond the part's edge in that direction.
      const ex = ux < 0 ? part.x - reach : ux > 0 ? right(part) + reach : cx
      const ey = uy < 0 ? part.y + part.h * 0.2 - reach * 0.6 : uy > 0 ? (ux === 0 ? bottom(part) + reach : cy + reach * 0.6) : cy
      const box = { x: ux < 0 ? ex - w : ux > 0 ? ex : ex - w / 2, y: uy < 0 ? ey - h : uy > 0 ? ey : ey - h / 2, w, h }
      if (!clear(box)) continue
      const end = nearestOn(part, { x: box.x + box.w / 2, y: box.y + box.h / 2 })
      const leader = { a: nearestOn(box, end), b: end }
      if (segLength(leader) > LEADER_MAX) continue
      const others = floor.parts.filter((p) => p !== part)
      if (others.some((r) => segmentHitsRect(leader, r))) continue
      if (floor.wires.some((wire) => segmentsCross(leader, wire)) || floor.leaders.some((l) => segmentsCross(leader, l))) continue
      return { box, leader }
    }
  }
  return null
}

// ─────────────────────────────────────────────────────────── part list ──

/**
 * Where the list of parts goes on a desktop stage when the parts wear balloons: the first corner of `area` (lower
 * left, lower right, upper left, upper right) where it covers no part and no box. Null when no corner is free.
 */
export function placeList(w: number, h: number, area: Rect, parts: readonly Rect[], boxes: readonly Rect[] = []): Rect | null {
  const pad = 8
  const corners = [
    { x: area.x + pad, y: bottom(area) - pad - h },
    { x: right(area) - pad - w, y: bottom(area) - pad - h },
    { x: area.x + pad, y: area.y + pad },
    { x: right(area) - pad - w, y: area.y + pad },
  ]
  for (const c of corners) {
    const box = { ...c, w, h }
    if (inside(box, area) && !parts.some((p) => overlaps(box, p, GAP)) && !boxes.some((b) => overlaps(box, b, GAP))) return box
  }
  return null
}
