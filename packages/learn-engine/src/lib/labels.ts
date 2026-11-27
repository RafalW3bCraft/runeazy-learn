/** A label on the stage: `x` is its centre, `y` its bottom edge (it sits on top of its part), in pixels. */
export interface LabelBox {
  x: number
  y: number
  w: number
  h: number
}

/** The part of the stage labels may use: nothing goes above `top` or outside `left` and `right`. */
export interface LabelBounds {
  top: number
  left: number
  right: number
}

/** How many of a part's numbers its card shows before the rest fold away behind "+2 more". */
export const CARD_ROWS = 3

/**
 * How full the cards are. On a roomy stage a card shows its first three numbers (0). When the cards cannot sit
 * apart, because the window is small or the system has many parts close together, each shows one number (1),
 * and if that is still too much, names only (2). A number that is bad is always shown.
 */
export type CardFit = 0 | 1 | 2
export const ROWS_AT_FIT: Record<CardFit, number> = { 0: CARD_ROWS, 1: 1, 2: 0 }

/** How many pairs of labels still cover each other, by more than `slack` pixels, once moved by `moved`. */
export function stillOverlapping(boxes: LabelBox[], moved: { dx: number; dy: number }[], slack = 1): number {
  let count = 0
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]
      const b = boxes[j]
      const ax = a.x + moved[i].dx
      const bx = b.x + moved[j].dx
      const ay = a.y + moved[i].dy
      const by = b.y + moved[j].dy
      const x = (a.w + b.w) / 2 - Math.abs(ax - bx)
      const y = Math.min(ay, by) - Math.max(ay - a.h, by - b.h)
      if (x > slack && y > slack) count++
    }
  }
  return count
}

/**
 * Keep the labels of parts that stand close together from covering one another. Each label wants to sit right
 * above its own part. Where two overlap they step apart by the shorter way: sideways (each moves half), or the
 * upper one moves up. A label never moves down, because down is where its own part is. No label moves further
 * than `limit`, so it always stays next to the part it names, and none leaves the `bounds`.
 */
export function spread(boxes: LabelBox[], bounds?: LabelBounds, gap = 6, limit = 110): { dx: number; dy: number }[] {
  const moved = boxes.map(() => ({ dx: 0, dy: 0 }))
  const within = (n: number) => Math.max(-limit, Math.min(limit, n))
  // How far a label may still go up, and how far it sticks out of the stage sideways.
  const headroom = (i: number) => (bounds ? boxes[i].y + moved[i].dy - boxes[i].h - bounds.top : Infinity)
  const keepInside = (i: number) => {
    if (!bounds) return
    const left = boxes[i].x + moved[i].dx - boxes[i].w / 2
    const right = left + boxes[i].w
    if (left < bounds.left) moved[i].dx += bounds.left - left
    else if (right > bounds.right) moved[i].dx -= right - bounds.right
    if (headroom(i) < 0) moved[i].dy -= headroom(i)
  }
  boxes.forEach((_, i) => keepInside(i))
  for (let round = 0; round < 30; round++) {
    let touched = false
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        const ax = a.x + moved[i].dx
        const ay = a.y + moved[i].dy
        const bx = b.x + moved[j].dx
        const by = b.y + moved[j].dy
        // How far the two reach into each other, with the gap they should keep.
        const sideways = (a.w + b.w) / 2 + gap - Math.abs(ax - bx)
        const depth = Math.min(ay, by) - Math.max(ay - a.h, by - b.h) + gap
        if (sideways <= 0 || depth <= 0) continue
        touched = true
        // The upper one would have to climb until its bottom clears the top of the lower one.
        const upper = ay <= by ? i : j
        const lower = upper === i ? j : i
        const up = Math.min(ay, by) - (Math.max(ay, by) - boxes[lower].h) + gap
        if (sideways <= up || up > headroom(upper) || Math.abs(moved[upper].dy - up) > limit) {
          const push = (ax <= bx ? -1 : 1) * (sideways / 2)
          moved[i].dx = within(moved[i].dx + push)
          moved[j].dx = within(moved[j].dx - push)
        } else {
          moved[upper].dy = within(moved[upper].dy - up)
        }
        keepInside(i)
        keepInside(j)
      }
    }
    if (!touched) break
  }
  return moved
}

// ───────────────────────────────────────────── part labels (DESIGN.md 7, 8) ──

/** The seconds of history a label's trace shows. */
export const TRACE_SECONDS = 30
/** How often the store keeps a sample of a live number (useAppStore: 2 a second). */
export const SAMPLE_SECONDS = 0.5

/**
 * A live number as a label shows it: the number in 20 px mono, the rest (a unit, "/ 40") smaller after it. A value
 * with no number at the front ("connected") is words and is shown whole.
 */
export function splitValue(value: string): { n: string; rest: string; words: boolean } {
  const m = /^\s*(-?[\d.,]+)\s*(.*)$/.exec(value)
  if (!m) return { n: value, rest: '', words: true }
  return { n: m[1], rest: m[2], words: false }
}

/**
 * The trace of the last TRACE_SECONDS of a live number, as the points of a polyline in a box w × h, scaled from zero
 * (or from its lowest value, when that is below zero) to its highest. Fewer than two samples draw nothing.
 */
export function tracePoints(values: readonly number[], w: number, h: number, pad = 1.5): string {
  const keep = Math.round(TRACE_SECONDS / SAMPLE_SECONDS)
  const v = values.slice(-keep)
  if (v.length < 2) return ''
  const lo = Math.min(0, ...v)
  const hi = Math.max(...v)
  const span = hi - lo || 1
  // The newest sample is always at the right edge; a short history starts part of the way along.
  const step = w / (keep - 1)
  const start = w - step * (v.length - 1)
  return v.map((n, i) => `${(start + i * step).toFixed(1)},${(h - pad - ((n - lo) / span) * (h - 2 * pad)).toFixed(1)}`).join(' ')
}

/**
 * Where the moment of the last move falls on a trace w wide: `at` is the move's time and `now` the time of the
 * newest sample, both on the live system's clock. Null when the move is older than the trace, or still to come.
 */
export function moveX(at: number | undefined, now: number, w: number): number | null {
  if (at === undefined || now < 0) return null
  const ago = now - at
  if (ago < 0 || ago > TRACE_SECONDS) return null
  return w * (1 - ago / TRACE_SECONDS)
}

/** Names of numbers that count a failure: errors, losses, refusals, wrong results. */
const FAILURE = /fail|error|lost|loss|refused|dropped|wrong|5xx|dead|turned away|stolen|overbooked|twice|without login|stale|out of step|not sent|too late/i
/** Names of numbers that say something is slow or backed up: those may take the slow tone. */
const SLOW = /time|lag|wait|behind|latency|queue|load|busy|offset/i

/**
 * How a part's number is coloured (DESIGN.md 5 and 8): red belongs to failure only, so a number is red when its part
 * is down, or when the scenario marks it bad and it counts a failure ("Failed reads", "Error rate"). A number the
 * scenario marks bad because it is slow or backed up ("Answer time", "Lag") takes the slow tone; one that is only low
 * but healthy ("Cache hit rate" 22% on a cold cache) stays in ink.
 */
export function numberTone(label: string, tone: string | undefined, partFailed: boolean): 'bad' | 'slow' | undefined {
  if (tone !== 'bad') return undefined
  if (partFailed || FAILURE.test(label)) return 'bad'
  return SLOW.test(label) ? 'slow' : undefined
}

const DIGITS = new Map<string, number>()
/**
 * A live number with a steady precision (DESIGN.md 8): once a number has shown a decimal it keeps one, so "4.3"
 * is not followed by "4" and then "3.7". Kept per number (its statKey) for the page's life.
 */
export function steady(key: string, n: string): string {
  const m = /^-?\d+(?:\.(\d+))?$/.exec(n)
  if (!m) return n
  const digits = Math.max(DIGITS.get(key) ?? 0, m[1]?.length ?? 0)
  DIGITS.set(key, digits)
  return Number(n).toFixed(digits)
}
