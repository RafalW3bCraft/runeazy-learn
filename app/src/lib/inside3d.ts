import type { InsideBox, InsideView } from '@runeazy/learn-engine/types'
import { insideStates, shownItems, type ShownItem } from './inside'

type V3 = [number, number, number]

/** A block on the 3D board: where it stands (in the board's own frame) and what it is. */
export interface Placed {
  key: string
  id: string
  box: string
  pos: V3
  item: ShownItem
  /** A table row: its value lies on a flat plate beside the block. */
  plate: boolean
}

/** A line between two blocks, drawn across the gap between them, with an arrowhead at `to` (and at `from` when `both`). */
export interface Link {
  from: V3
  to: V3
  /** How far from each block's centre the line starts and stops. */
  trim: number
  both: boolean
}

/** A platform on the floor for one data structure. Its size is fixed for the whole view, so nothing jumps. */
export interface Zone {
  box: InsideBox
  x: number
  z: number
  w: number
  d: number
  /** ring: its radius. */
  ring?: number
  /** Where an item goes on this platform at one step. */
  slot: (index: number, item: ShownItem, all: ShownItem[]) => [number, number]
  /** Lines to draw between blocks: list links and tree branches. */
  links: (placed: Placed[]) => Link[]
  /** table: how far the rows start below the column headings. */
  head: number
}

const LIST = { pitch: 2.75, perRow: 7, row: 1.9 }
/** A table row is a key block and, beside it, a plate for the value. */
export const PLATE = { x: 2.35, w: 2.6 }
/** A list whose two ends are named keeps this much room at each end for the name. */
export const END_PAD = 1.7
const TABLE = { pitch: 5.1, perCol: 5, row: 1.75 }
const TREE = { pitch: 2.5, row: 2.1 }
const GAP = 1.8

/** How many items a box shows at most over the whole view, struck-out ones included. */
function capacity(view: InsideView, box: string): number {
  let most = 0
  for (let at = 0; at < view.steps.length; at++) most = Math.max(most, shownItems(view, at, box).length)
  return Math.max(1, most)
}

/** Where each node of a tree goes: leaves side by side, each parent over its children. */
function treeSlots(items: ShownItem[]): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>()
  const live = items.filter((i) => i.state !== 'gone')
  const roots = live.filter((i) => !i.parent || !live.some((x) => x.id === i.parent))
  let leaf = 0
  const place = (node: ShownItem, depth: number): number => {
    const xs = live.filter((c) => c.parent === node.id).map((c) => place(c, depth + 1))
    const x = xs.length ? (xs[0] + xs[xs.length - 1]) / 2 : 1.4 + leaf++ * TREE.pitch
    out.set(node.id, [x, 1.2 + depth * TREE.row])
    return x
  }
  roots.forEach((r) => place(r, 0))
  // A struck-out node stays where it was drawn, beside the others.
  for (const i of items) if (!out.has(i.id)) out.set(i.id, [1.4 + leaf++ * TREE.pitch, 1.2])
  return out
}

const plans = new WeakMap<InsideView, Zone[]>()

/**
 * Lay out the board for a whole view: one platform per box, in rows, sized for the most it ever holds. Rows
 * are broken at whichever of a few widths lets the board be drawn largest on a stage of the usual shape.
 */
export function planInside(view: InsideView): Zone[] {
  const known = plans.get(view)
  if (known) return known
  let best: Zone[] = []
  let bestZoom = 0
  for (const wide of [18, 22, 26, 32, 40, 46, 54]) {
    const zones = pack(view, wide)
    const width = Math.max(...zones.map((z) => z.x + z.w))
    const depth = Math.max(...zones.map((z) => z.z + z.d))
    // How large the board can be drawn: the stage is about 900 by 540 pixels, and depth is seen foreshortened.
    const zoom = Math.min(900 / width, 540 / (depth * 0.77 + 2))
    if (zoom > bestZoom + 0.01) {
      bestZoom = zoom
      best = zones
    }
  }
  plans.set(view, best)
  return best
}

function pack(view: InsideView, WIDE: number): Zone[] {
  const zones: Zone[] = []
  let x = 0
  let z = 0
  let rowDepth = 0
  for (const box of view.boxes) {
    const cap = capacity(view, box.id)
    let w = 3.4
    let d = 3.4
    let ring: number | undefined
    let slot: Zone['slot'] = () => [w / 2, d / 2]
    let links: Zone['links'] = () => []
    let head = 0
    if (box.kind === 'list') {
      const rows = Math.ceil(cap / LIST.perRow)
      const pad = box.ends ? END_PAD : 0
      w = Math.max(4.2, Math.min(cap, LIST.perRow) * LIST.pitch + 0.4) + pad * 2
      d = rows * LIST.row + 0.6
      slot = (i) => [pad + 1.4 + (i % LIST.perRow) * LIST.pitch, 1.25 + Math.floor(i / LIST.perRow) * LIST.row]
      if (box.arrows)
        links = (placed) => {
          const mine = placed.filter((p) => p.box === box.id && p.item.state !== 'gone')
          return mine.slice(1).map((p, i) => ({ from: lift(mine[i].pos), to: lift(p.pos), trim: 1.0, both: box.arrows === 'both' }))
        }
    } else if (box.kind === 'table' || box.kind === 'vars') {
      const cols = Math.ceil(cap / TABLE.perCol)
      const rows = Math.min(cap, TABLE.perCol)
      head = box.cols ? 0.5 : 0
      w = cols * TABLE.pitch + 0.3
      d = rows * TABLE.row + 0.5 + head
      slot = (i) => [1.35 + Math.floor(i / TABLE.perCol) * TABLE.pitch, 1.0 + head + (i % TABLE.perCol) * TABLE.row]
    } else if (box.kind === 'ring') {
      // A circle big enough to read, small enough to leave the board room: crowded points step outward instead.
      const r = Math.max(3.2, Math.min(5.2, cap * 0.5))
      ring = r
      // Points too close together on the circle to stand side by side step outward, onto a second or third circle.
      const STEP = 1.3
      const near = (2.2 / r) * (180 / Math.PI)
      const tiers = (all: ShownItem[]) => {
        const out = new Map<string, number>()
        let before: { at: number; tier: number } | undefined
        for (const it of [...all].sort((x, y) => (x.at ?? 0) - (y.at ?? 0))) {
          const at = it.at ?? 0
          const tier = before && at - before.at < near ? (before.tier + 1) % 3 : 0
          out.set(`${it.id}/${it.state === 'gone'}`, tier)
          before = { at, tier }
        }
        return out
      }
      w = d = (r + STEP * 2) * 2 + 2.8
      slot = (_i, item, all) => {
        const a = ((item.at ?? 0) * Math.PI) / 180
        const at = r + (tiers(all).get(`${item.id}/${item.state === 'gone'}`) ?? 0) * STEP
        return [w / 2 + Math.sin(a) * at, d / 2 - Math.cos(a) * at]
      }
    } else if (box.kind === 'tree') {
      let leaves = 1
      let depth = 1
      for (let at = 0; at < view.steps.length; at++) {
        const spots = [...treeSlots(shownItems(view, at, box.id)).values()]
        leaves = Math.max(leaves, ...spots.map(([sx]) => Math.round((sx - 1.4) / TREE.pitch) + 1))
        depth = Math.max(depth, ...spots.map(([, sz]) => Math.round((sz - 1.2) / TREE.row) + 1))
      }
      w = Math.max(4.2, leaves * TREE.pitch + 0.4)
      d = depth * TREE.row + 0.4
      slot = (_i, item, all) => treeSlots(all).get(item.id) ?? [1.4, 1.2]
      links = (placed) => {
        const mine = placed.filter((p) => p.box === box.id && p.item.state !== 'gone')
        return mine.flatMap((p) => {
          const parent = mine.find((q) => q.id === p.item.parent)
          return parent ? [{ from: lift(parent.pos), to: lift(p.pos), trim: 0.62, both: false }] : []
        })
      }
    }
    if (x > 0 && x + w > WIDE) {
      x = 0
      z += rowDepth + GAP + 1.2
      rowDepth = 0
    }
    zones.push({ box, x, z, w, d, ring, slot, links, head })
    x += w + GAP
    rowDepth = Math.max(rowDepth, d)
  }
  return zones
}

const lift = (p: V3): V3 => [p[0], 0.45, p[2]]

/** Every block on the board at one step, in the board's frame. */
export function placeItems(view: InsideView, at: number, zones: Zone[]): Placed[] {
  return zones.flatMap((zone) => {
    if (zone.box.kind === 'meter') return []
    const items = shownItems(view, at, zone.box.id)
    return items.map((item, i) => {
      const [lx, lz] = zone.slot(i, item, items)
      return { key: `${zone.box.id}/${item.id}${item.state === 'gone' ? '/gone' : ''}`, id: item.id, box: zone.box.id, pos: [zone.x + lx, 0, zone.z + lz] as V3, item, plate: (zone.box.kind === 'table' || zone.box.kind === 'vars') && Boolean(item.sub) }
    })
  })
}

/** Seconds, at normal speed, between the beats of a step's scene. */
const BEAT = { hop: 0.6, sink: 0.55, jump: 0.85, drop: 0.7 }

/** How long the pointer rests on each stop: shorter when it has many to visit, so its tour stays under 2.5 s. */
export const pointerHop = (stops: number) => Math.min(BEAT.hop, 2.5 / Math.max(1, stops))

/**
 * The scene a step plays, in order: the pointer visits what the step is about; what leaves sinks; what moves
 * jumps; what is new drops in. Returns the pointer's stops, when each block moves, and how long it all takes.
 */
export function stepScript(view: InsideView, at: number, zones: Zone[], placed: Placed[]) {
  const step = view.steps[at]
  const hi = step?.hi ?? []
  const stops: V3[] = []
  // Each thing once: a box at its middle, a piece of data where it first stands (not where a copy is about to land).
  for (const id of hi) {
    const zone = zones.find((z) => z.box.id === id)
    const block = placed.find((p) => p.id === id && p.item.state !== 'gone' && p.item.state !== 'new') ?? placed.find((p) => p.id === id && p.item.state !== 'gone')
    if (zone) stops.push([zone.x + zone.w / 2, 0, zone.z + zone.d / 2])
    else if (block) stops.push(block.pos)
  }
  const pointer = stops.slice(0, 6)
  const hop = pointerHop(pointer.length)
  const before = at > 0 ? insideStates(view)[at - 1] : undefined
  const seen = new Set<string>()
  if (before) for (const v of Object.values(before)) if (Array.isArray(v)) v.forEach((i) => seen.add(i.id))
  const gone = placed.some((p) => p.item.state === 'gone')
  const t0 = pointer.length ? pointer.length * hop + 0.2 : 0
  const change = t0 + (gone ? BEAT.sink : 0)
  const jumps = placed.some((p) => p.item.state === 'new' && seen.has(p.id))
  const drops = change + (jumps ? BEAT.jump : 0)
  const delay = new Map<string, number>()
  for (const p of placed) {
    if (p.item.state === 'gone') delay.set(p.key, t0)
    else if (p.item.state === 'new' && !seen.has(p.id)) delay.set(p.key, drops)
    else delay.set(p.key, change)
  }
  const total = drops + (placed.some((p) => p.item.state === 'new' && !seen.has(p.id)) ? BEAT.drop : 0) + 0.3
  return { pointer, hop, delay, change, total }
}

/** How long a step's scene lasts, in seconds at normal speed. */
export function stepTime(view: InsideView, at: number): number {
  const zones = planInside(view)
  return stepScript(view, at, zones, placeItems(view, at, zones)).total
}
