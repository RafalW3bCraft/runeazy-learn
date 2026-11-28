import type { NodeType } from '@runeazy/learn-engine/types'

/**
 * The stage's own parts (engine/models: Rack, Appliance, Laptop, Discs, Tray, Cloud), drawn flat in SVG for the floor
 * plan, seen from the stage's one direction and in its proportions. They are not new art: each is the same model,
 * projected once, and coloured with the stage tokens (--stage-top, -left, -right, -ink), so both sheets follow.
 */
type Pt = [number, number]
type Shape = { cls: string; pts?: Pt[]; line?: [Pt, Pt]; dot?: { at: Pt; r: number } }

const C = Math.cos(Math.PI / 6)
/** The stage's projection: x towards the lower right, y (the model's z) towards the lower left, z up. */
const P = (x: number, y: number, z: number): Pt => [(x - y) * C, (x + y) * 0.5 - z]

/** A box: its three faces that face the stage's camera. */
function box(x: number, y: number, z: number, w: number, d: number, h: number): Shape[] {
  const t = z + h
  return [
    { cls: 'l', pts: [P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, t), P(x, y + d, t)] },
    { cls: 'r', pts: [P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, t), P(x + w, y, t)] },
    { cls: 't', pts: [P(x, y, t), P(x + w, y, t), P(x + w, y + d, t), P(x, y + d, t)] },
  ]
}
/** A box centred on x and y, standing on z. */
const slab = (cx: number, cy: number, z: number, w: number, d: number, h: number) => box(cx - w / 2, cy - d / 2, z, w, d, h)
const mark = (a: [number, number, number], b: [number, number, number]): Shape => ({ cls: 'k', line: [P(...a), P(...b)] })

/** A stack of rack units, as Rack: the marks and the light on the front of each unit. */
function rack(units: number, width: number): Shape[] {
  const H = 0.4
  const GAP = 0.05
  const f = width / 2
  return Array.from({ length: units }, (_, i) => {
    const y = i * (H + GAP)
    return [
      ...slab(0, 0, y, width, width, H),
      mark([-width * 0.37, f, y + H / 2 + 0.06], [width * 0.05, f, y + H / 2 + 0.06]),
      mark([-width * 0.37, f, y + H / 2 - 0.07], [-width * 0.11, f, y + H / 2 - 0.07]),
      { cls: 'k', dot: { at: P(width * 0.32, f, y + H / 2), r: 0.06 } },
    ]
  }).flat()
}

/** The low network box, as Appliance: four ports and two lights on its front. */
function appliance(): Shape[] {
  const W = 1.9
  const H = 0.4
  const D = 1.2
  const f = D / 2
  const port = (x: number): Shape => ({ cls: 'k', pts: [P(x - 0.09, f, 0.12), P(x + 0.09, f, 0.12), P(x + 0.09, f, 0.29), P(x - 0.09, f, 0.29)] })
  return [...slab(0, 0, 0, W, D, H), ...[0, 1, 2, 3].map((i) => port(-0.62 + i * 0.27)), { cls: 'k', dot: { at: P(0.56, f, 0.2), r: 0.05 } }, { cls: 'k', dot: { at: P(0.74, f, 0.2), r: 0.05 } }]
}

/** The laptop: its base, and its screen tilted back with a page on it. */
function laptop(): Shape[] {
  const back = -0.31
  const lean = 0.84 * Math.sin(0.28)
  const rise = 0.84 * Math.cos(0.28)
  const s = (u: number, v: number): Pt => P(u, back - lean * v, 0.07 + rise * v)
  return [
    ...slab(0, 0.12, 0, 1.3, 0.86, 0.07),
    { cls: 'l', pts: [s(-0.65, 0), s(0.65, 0), s(0.65, 1), s(-0.65, 1)] },
    { cls: 'k', pts: [s(-0.57, 0.86), s(0.57, 0.86), s(0.57, 0.96), s(-0.57, 0.96)] },
    { cls: 'k', line: [s(-0.53, 0.64), s(-0.03, 0.64)] },
    { cls: 'k', line: [s(-0.53, 0.5), s(-0.17, 0.5)] },
  ]
}

/** Points round a circle lying flat at height z, from angle a to b. */
const arc = (r: number, z: number, a: number, b: number, n = 16): Pt[] => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n).map((t) => P(r * Math.cos(t), r * Math.sin(t), z))

/** Three stacked discs, as Discs: a database. */
function discs(): Shape[] {
  const R = 0.62
  const H = 0.32
  const GAP = 0.07
  // The outline of an upright cylinder seen from the stage is where the circle meets the view: at -45 and 135 degrees.
  const a = -Math.PI / 4
  const b = (3 * Math.PI) / 4
  return [0, 1, 2].flatMap((i) => {
    const z = i * (H + GAP)
    return [
      { cls: 'l', pts: [...arc(R, z, a, b), ...arc(R, z + H, b, a)] },
      { cls: 't', pts: arc(R, z + H, 0, Math.PI * 2, 32) },
    ]
  })
}

/** A tray of waiting messages, as Tray, with three of them in it. */
function tray(): Shape[] {
  return [...slab(0, 0, 0, 2, 0.86, 0.16), ...[0, 1, 2].flatMap((i) => slab(0.62 - i * 0.42, 0, 0.16, 0.13, 0.6, 0.34))]
}

/** The cloud lying flat, as Cloud: the same outline, raised by its depth. */
function cloud(): Shape[] {
  const outline: [number, number][] = []
  const line = (x: number, y: number) => outline.push([x, y])
  const absarc = (cx: number, cy: number, r: number, a: number, b: number) => {
    for (let i = 0; i <= 12; i++) {
      const t = a + ((b - a) * i) / 12
      line(cx + r * Math.cos(t), cy + r * Math.sin(t))
    }
  }
  line(-0.75, -0.4)
  line(0.75, -0.4)
  absarc(0.75, -0.05, 0.35, -Math.PI / 2, Math.PI / 2)
  absarc(0.3, 0.3, 0.42, 0, Math.PI * 0.85)
  absarc(-0.35, 0.22, 0.38, Math.PI * 0.25, Math.PI * 1.05)
  absarc(-0.75, -0.08, 0.32, Math.PI * 0.6, Math.PI * 1.5)
  // The shape lies on the floor: its y is the model's -z.
  const at = (z: number) => outline.map(([x, y]) => P(x, -y, z))
  return [
    { cls: 'r', pts: at(0) },
    { cls: 't', pts: at(0.28) },
  ]
}

const SHAPES: Record<NodeType, () => Shape[]> = {
  server: () => rack(3, 1.1),
  service: () => rack(3, 0.95),
  worker: () => rack(2, 1),
  cdn: () => rack(2, 1.1),
  cache: () => rack(2, 1.1),
  loadbalancer: appliance,
  dns: appliance,
  gateway: appliance,
  ratelimiter: appliance,
  client: laptop,
  database: discs,
  queue: tray,
  cloud,
}

/** Each part once, fitted into a 30 by 30 box with a 2 px margin, as SVG markup. */
const drawn = new Map<NodeType, string>()
function draw(type: NodeType): string {
  const known = drawn.get(type)
  if (known) return known
  const shapes = SHAPES[type]()
  const all = shapes.flatMap((s) => s.pts ?? (s.line ? [...s.line] : s.dot ? [s.dot.at] : []))
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const k = 26 / Math.max(x1 - x0, y1 - y0)
  const ox = 15 - ((x0 + x1) / 2) * k
  const oy = 28 - y1 * k
  const f = (p: Pt) => `${(ox + p[0] * k).toFixed(2)},${(oy + p[1] * k).toFixed(2)}`
  const svg = shapes
    .map((s) => {
      if (s.pts) return `<polygon class="${s.cls}" points="${s.pts.map(f).join(' ')}"/>`
      if (s.line) {
        const [a, b] = s.line.map(f)
        const [ax, ay] = a.split(',')
        const [bx, by] = b.split(',')
        return `<line class="${s.cls}" x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}"/>`
      }
      const [cx, cy] = f(s.dot!.at).split(',')
      return `<circle class="${s.cls}" cx="${cx}" cy="${cy}" r="${Math.max(0.9, s.dot!.r * k).toFixed(2)}"/>`
    })
    .join('')
  drawn.set(type, svg)
  return svg
}

export function PartIcon({ type }: { type: NodeType }) {
  return <svg className="fp-iso" viewBox="0 0 30 30" aria-hidden dangerouslySetInnerHTML={{ __html: draw(type) }} />
}
