import type { InsideBox, InsideItem, InsideStep, InsideView } from '@runeazy/learn-engine/types'
import { within } from '@runeazy/learn-engine/lib/walkthrough'

/** What every box holds at one step: its items, or for a meter its number. */
export type BoxState = Record<string, InsideItem[] | number>

/** An item as drawn at one step: whether it just came, just changed, is about to go, or has just gone. */
export interface ShownItem extends InsideItem {
  state: 'new' | 'changed' | 'gone' | 'same'
  hi: boolean
  bad: boolean
}

/** Where the learner is in the Inside step: which part's view is open, which of its steps, and whether it plays by itself. */
export interface InsideAt {
  view: number
  step: number
  playing: boolean
}

const fitted = new WeakMap<InsideAt, WeakMap<readonly InsideView[], InsideAt>>()

/**
 * The same place, brought within what these views have: a view that exists and a step of it that exists. Like
 * `fitWalk` (lib/walkthrough.ts): a place that already fits comes back as the same object.
 */
export function fitInside(at: InsideAt, views: readonly InsideView[]): InsideAt {
  if (views.length === 0) return at
  const view = within(at.view, views.length)
  // In another view than the one it was in, the first step.
  const step = view === at.view ? within(at.step, views[view].steps.length) : 0
  if (view === at.view && step === at.step) return at
  let known = fitted.get(at)
  if (!known) fitted.set(at, (known = new WeakMap()))
  let fit = known.get(views)
  if (!fit) known.set(views, (fit = { view, step, playing: false }))
  return fit
}

const cache = new WeakMap<InsideView, BoxState[]>()

/**
 * What the boxes hold at each step. A step only says what changes; every box it does not name keeps what it
 * had. Before the first step every list is empty and every meter at 0.
 */
export function insideStates(view: InsideView): BoxState[] {
  const known = cache.get(view)
  if (known) return known
  let now: BoxState = Object.fromEntries(view.boxes.map((b) => [b.id, b.kind === 'meter' ? 0 : []]))
  const states = view.steps.map((step) => (now = { ...now, ...step.set }))
  cache.set(view, states)
  return states
}

/** The lines of code a step is about, as a set of line numbers counted from 1. */
export function stepLines(step: InsideStep | undefined): Set<number> {
  const line = step?.line
  if (line === undefined) return new Set()
  const [a, b] = typeof line === 'number' ? [line, line] : line
  return new Set(Array.from({ length: b - a + 1 }, (_, i) => a + i))
}

/**
 * A box's items as drawn at step `at`. Items that came at this step are new; items that were there one step
 * earlier and are gone now are still drawn once, in their old place, fading out, so the learner sees what left.
 */
export function shownItems(view: InsideView, at: number, box: string): ShownItem[] {
  const states = insideStates(view)
  const step = view.steps[at]
  const now = states[at]?.[box]
  const before = at > 0 ? states[at - 1]?.[box] : undefined
  const items = Array.isArray(now) ? now : []
  const old = Array.isArray(before) ? before : []
  const hi = new Set(step?.hi ?? [])
  const bad = new Set(step?.bad ?? [])
  const mark = (item: InsideItem, state: ShownItem['state']): ShownItem => ({ ...item, state, hi: hi.has(item.id), bad: bad.has(item.id) })
  const shown = items.map((item) => {
    const was = old.find((o) => o.id === item.id)
    return mark(item, at > 0 && !was ? 'new' : was && (was.text !== item.text || was.sub !== item.sub) ? 'changed' : 'same')
  })
  // Put each gone item back where it was: after the item that came before it then, if that one is still here.
  old.forEach((item, i) => {
    if (items.some((n) => n.id === item.id)) return
    const prev = old[i - 1]
    const where = prev ? shown.findIndex((s) => s.id === prev.id) + 1 : 0
    shown.splice(where, 0, mark(item, 'gone'))
  })
  return shown
}

/** How long Play stays on a step, in milliseconds: long enough to read its text. */
export const readTime = (step: InsideStep | undefined) => Math.max(2600, Math.min(7000, 1400 + (step?.text.length ?? 0) * 28))

/** The hues tokens are drawn in: distinct, calm, and readable with dark text in both themes. */
const HUES = [222, 168, 266, 32, 330, 196, 96, 8, 286, 48]

/** A token's colour, from its id: the same piece of data has the same colour wherever it goes. */
export function tokenHue(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return HUES[h % HUES.length]
}

// ───────────────────────────────────────────────────── the boards, drawn flat ──
//
// Go deeper, Inside (DESIGN.md 04): each box is a board in the stage's materials (a paper face with an ink outline and
// two shaded sides), its items slabs and plates on it, and asks and answers as labelled arrows between the boards.
// Everything is laid out in pixels at the size it is drawn (board text 15 px), once per view and wide enough for
// what the box ever holds, so nothing jumps from step to step.

/** Width of one character of 15 px mono, and of 15 px semibold sans on average. */
export const CH = 9
const CH_SANS = 7.5
/** Room for a board's title and its second line above it. */
export const TITLE_H = 46
/** One more line of a title. */
export const LINE_H = 19
const PAD = 18
/** The gap between boards side by side that no wire runs between. */
const GAP_PLAIN = 36
const GAP_Y = 40
/** A value never wraps below this many characters, or its whole length when shorter ("product:42", '{"name":"Mug"}'). */
const VAL_FLOOR = 14
/** Most characters on a line of a wire's label, from the widest the layout tries to the narrowest. */
const LABEL_CHARS = [22, 14, 10]
/** Room a wire's label keeps clear of the boards on each side of it. */
const LABEL_PAD = 6

/**
 * A wire's label in lines of at most `max` characters: broken at spaces, and a word longer than `max` after its
 * colons and commas, cut only when a piece is still longer ('{"name":"Desk lamp"}' at 10 is '{"name":', '"Desk', 'lamp"}').
 */
export function labelLines(label: string, max: number): string[] {
  const pieces: { t: string; space: boolean }[] = []
  label
    .trim()
    .split(/\s+/)
    .forEach((word, wi) => {
      const parts = word.length > max ? word.split(/(?<=[:,])/) : [word]
      parts.forEach((p, pi) => {
        for (let i = 0; i < p.length; i += max) pieces.push({ t: p.slice(i, i + max), space: wi > 0 && pi === 0 && i === 0 })
      })
    })
  const out: string[] = []
  let cur = ''
  for (const { t, space } of pieces) {
    const joined = cur ? cur + (space ? ' ' : '') + t : t
    if (cur && joined.length > max) {
      out.push(cur)
      cur = t
    } else cur = joined
  }
  if (cur) out.push(cur)
  return out
}

/** How wide a wire's label is drawn, its lines at `max` characters: 15 px mono and a little room each side. */
export const labelWidth = (label: string, max: number) => longest(labelLines(label, max)) * CH + 12

/** Every wire label between two boxes over the whole view, either way. */
function wiresBetween(view: InsideView, a: string, b: string): string[] {
  return view.steps.flatMap((s) => (s.flow ?? []).filter((f) => (f.from === a && f.to === b) || (f.from === b && f.to === a)).map((f) => f.label))
}

/** The gutter two boards side by side need: their wires' labels fit in it, clear of both boards (04). */
export function gutter(view: InsideView, a: InsideBox, b: InsideBox, labelChars: number): number {
  const labels = wiresBetween(view, a.id, b.id)
  if (!labels.length) return GAP_PLAIN
  return Math.max(GAP_PLAIN, ...labels.map((l) => labelWidth(l, labelChars) + 9 + LABEL_PAD * 2))
}

/** A board for one box, placed. Rows of a table or of variables are `rowH` apart. */
export interface Board {
  box: InsideBox
  /** Where the board's face is: the title stands above it, from y - TITLE_H. */
  x: number
  y: number
  w: number
  h: number
  /** The title and the line under it: "Redis: what the cache holds", "Key and value". */
  title: string
  /** The title as drawn, on one line or two, and the room it and the line under it take above the face. */
  titleLines: string[]
  titleH: number
  sub: string
  /** table and vars: the key slab's width and the value plate's width; list: one cell's width. */
  keyW: number
  valW: number
  /** The height of one slab, of the tallest value plate (table and vars), and the distance from one row to the next. */
  slabH: number
  plateH: number
  rowH: number
  /** Most characters on a line of a key and of a value before it wraps. */
  keyChars: number
  valChars: number
  /** list: cells on a row before the next row starts. */
  perRow: number
}

export interface BoardLayout {
  boards: Board[]
  width: number
  height: number
  /** Most characters on a line of a wire's label in this layout (labelLines). */
  labelChars: number
  /** The phone's column: wires run in a lane left of the boards, their labels in the gaps between boards. */
  column?: boolean
}

/** Text broken into lines of at most `max` characters, at spaces and commas where it can, else anywhere. */
export function wrapText(text: string, max: number): string[] {
  if (max < 1 || text.length <= max) return [text]
  const out: string[] = []
  let rest = text
  while (rest.length > max) {
    const cut = Math.max(rest.lastIndexOf(' ', max), rest.lastIndexOf(',', max - 1) + 1)
    const at = cut > max / 3 ? cut : max
    out.push(rest.slice(0, at).trimEnd())
    rest = rest.slice(at).trimStart()
  }
  if (rest) out.push(rest)
  return out
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** A label's first letter in lower case, unless the first word is a name ("PostgreSQL", "LRU"). */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) && !/^[A-Z][a-z]*[A-Z]/.test(s.split(' ')[0]) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

/** A board's title: its label when the label names whose it is ("Redis: what the cache holds"), else the part's name before it. */
export function boardTitle(box: InsideBox, part: string): string {
  return box.label.includes(':') || !part ? box.label : `${part}: ${lowerFirst(box.label)}`
}

/** The line under a board's title: what its two columns are, or what the ends of a list mean. */
export function boardSub(box: InsideBox): string {
  if (box.kind === 'vars') return 'Name and value'
  if (box.kind === 'table') return box.cols ? `${upper(box.cols[0])} and ${box.cols[1]}` : 'Key and value'
  if (box.kind === 'list' && box.ends) return `${upper(box.ends[0])} to ${box.ends[1]}`
  if (box.kind === 'meter') return box.max !== undefined ? `Out of ${box.max}${box.unit ? ` ${box.unit}` : ''}` : ''
  return ''
}

/** Every item a box ever shows over the view, gone ones included. */
function everItems(view: InsideView, box: string): { most: number; items: InsideItem[] } {
  let most = 0
  const items: InsideItem[] = []
  for (let at = 0; at < view.steps.length; at++) {
    const shown = shownItems(view, at, box)
    // What a step looked for and did not find is drawn in the box too, as one more row.
    const ghosts = lookedFor(view, at).filter((g) => g.box === box)
    most = Math.max(most, shown.length + ghosts.length)
    items.push(...shown, ...ghosts.map((g) => ({ id: `?${g.key}`, text: g.key, sub: 'not here' })))
  }
  return { most: Math.max(1, most), items }
}

const longest = (texts: string[]) => texts.reduce((n, t) => Math.max(n, t.length), 0)

/** The widest a title makes its board before it wraps onto a second line. */
const TITLE_MAX = 330

/** One board, sized for what its box ever holds, at the origin, with its title wrapped to its width. */
function sizeBoard(view: InsideView, box: InsideBox, part: string, valCap = 24, perRowCap = 6, titleCap = TITLE_MAX): Board {
  const b = sizeFace(view, box, part, valCap, perRowCap, titleCap)
  const titleLines = wrapText(b.title, Math.max(8, Math.floor((b.w - 24) / CH_SANS)))
  return { ...b, titleLines, titleH: TITLE_H + (titleLines.length - 1) * LINE_H }
}

function sizeFace(view: InsideView, box: InsideBox, part: string, valCap: number, perRowCap: number, titleCap: number): Omit<Board, 'titleLines' | 'titleH'> {
  const { most, items } = everItems(view, box.id)
  const title = boardTitle(box, part)
  const sub = boardSub(box)
  const titleW = Math.min(titleCap, 24 + title.length * CH_SANS)
  const base = { box, x: 0, y: 0, title, sub, keyW: 0, valW: 0, slabH: 40, plateH: 0, rowH: 62, keyChars: 0, valChars: 0, perRow: 1 }
  if (box.kind === 'table' || box.kind === 'vars') {
    const keyChars = Math.min(15, Math.max(2, longest(items.map((i) => i.text))))
    // A value is never squeezed under its whole length, or VAL_FLOOR characters for a longer one: no "product:" over "42".
    const most_ = longest(items.map((i) => i.sub ?? ''))
    const valChars = Math.max(Math.min(most_, VAL_FLOOR), Math.min(valCap, Math.max(6, most_)))
    const keyW = Math.max(44, keyChars * CH + 14)
    const valW = valChars * CH + 20
    const keyLines = items.reduce((n, i) => Math.max(n, wrapText(i.text, keyChars).length), 1)
    const valLines = items.reduce((n, i) => Math.max(n, wrapText(i.sub ?? '', valChars).length), 1)
    const crowded = most > 5
    // The key's slab is as tall as its own lines; a value on two lines has a taller plate of its own, centred on it.
    const slabH = Math.max(crowded ? 32 : 40, keyLines * 20 + 14)
    const tall = Math.max(slabH, plateHeight(slabH, valLines))
    const rowH = tall + (crowded || most > 3 ? 10 : 22)
    const w = Math.max(titleW, PAD + keyW + 16 + valW + PAD)
    return { ...base, keyW, valW, keyChars, valChars, slabH, plateH: tall, rowH, w, h: PAD + 4 + (most - 1) * rowH + tall + PAD + 4 }
  }
  if (box.kind === 'list') {
    const chars = Math.min(14, Math.max(2, longest(items.map((i) => i.text)), longest(items.map((i) => i.sub ?? ''))))
    const cell = Math.max(44, chars * CH + 20)
    const hasSub = items.some((i) => i.sub)
    const slabH = hasSub ? 56 : 40
    const gap = box.arrows === 'both' ? 46 : box.arrows ? 34 : 14
    const perRow = Math.max(1, Math.min(most, perRowCap))
    const rows = Math.ceil(most / perRow)
    const w = Math.max(titleW, PAD * 2 + perRow * cell + (perRow - 1) * gap)
    return { ...base, keyW: cell, valW: gap, keyChars: chars, slabH, rowH: slabH + 18, perRow, w, h: PAD + rows * (slabH + 18) - 18 + PAD + (box.ends ? 20 : 0) }
  }
  if (box.kind === 'meter') return { ...base, w: Math.max(titleW, 260), h: 64 }
  if (box.kind === 'ring') {
    const chars = Math.min(12, Math.max(2, longest(items.map((i) => i.text))))
    const r = Math.max(70, Math.min(120, most * 16))
    const cell = chars * CH + 16
    return { ...base, keyW: cell, keyChars: chars, slabH: 30, w: Math.max(titleW, 2 * r + 2 * cell + PAD * 2), h: 2 * r + 30 + PAD * 2, valW: r }
  }
  // tree: one row per depth, leaves side by side.
  const chars = Math.min(14, Math.max(2, longest(items.map((i) => i.text))))
  const cell = Math.max(44, chars * CH + 20)
  const ids = new Map(items.map((i) => [i.id, i]))
  const depthOf = (i: InsideItem, n = 0): number => (i.parent && ids.has(i.parent) && n < 12 ? depthOf(ids.get(i.parent)!, n + 1) : n)
  const depth = items.reduce((d, i) => Math.max(d, depthOf(i)), 0) + 1
  const leaves = Math.max(1, Math.min(most, 8))
  return { ...base, keyW: cell, keyChars: chars, slabH: 36, rowH: 64, w: Math.max(titleW, PAD * 2 + leaves * (cell + 12)), h: PAD * 2 + (depth - 1) * 64 + 36 }
}

const layouts = new WeakMap<InsideView, Map<string, BoardLayout>>()

/**
 * The boards of a view, laid out for a stage `width` pixels wide: the boards that hold rows (tables, variables,
 * trees, rings) side by side, then the lists and meters under them, a row each; a row that would be wider than the
 * stage breaks. `part` is the part's name, for boards whose label does not say whose they are.
 */
export function boardLayout(view: InsideView, width: number, part: string): BoardLayout {
  const key = `${Math.round(width / 40)}|${part}`
  if (width < COLUMN_BELOW) return columnLayout(view, width, part, key)
  let byWidth = layouts.get(view)
  const known = byWidth?.get(key)
  if (known) return known
  const sized = view.boxes.map((b) => sizeBoard(view, b, part))
  const isTall = (b: Board) => b.box.kind !== 'list' && b.box.kind !== 'meter'
  // Boards that hold rows stand side by side when they can. To fit, first the wires' labels take two lines, then long
  // values wrap (never under their floor), then titles wrap, then labels take three lines; only then does a row break.
  let labelChars = LABEL_CHARS[0]
  const gapAfter = (row: Board[], i: number) => gutter(view, row[i].box, row[i + 1].box, labelChars)
  const rowWidth = () => {
    const tall = sized.filter(isTall)
    return tall.reduce((w, b, i) => w + b.w + (i < tall.length - 1 ? gapAfter(tall, i) : 0), 0)
  }
  if (rowWidth() > width) labelChars = LABEL_CHARS[1]
  for (let guard = 0; guard < 40 && rowWidth() > width; guard++) {
    const widest = sized
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => (b.box.kind === 'table' || b.box.kind === 'vars') && b.valChars > VAL_FLOOR)
      .sort((x, y) => y.b.w - x.b.w)[0]
    if (!widest) break
    sized[widest.i] = sizeBoard(view, widest.b.box, part, widest.b.valChars - 2)
  }
  if (rowWidth() > width)
    sized.forEach((b, i) => {
      if (!isTall(b)) return
      const face = sizeBoard(view, b.box, part, b.valChars, 6, 0)
      if (face.w < b.w) sized[i] = sizeBoard(view, b.box, part, b.valChars, 6, face.w)
    })
  if (rowWidth() > width) labelChars = LABEL_CHARS[2]
  const tall = sized.filter(isTall)
  const flat = sized.filter((b) => !isTall(b))
  const boards: Board[] = []
  // `top` is where the next row's titles start; a row's faces stand under its tallest title.
  let top = 0
  let total = 0
  const row = (row: Board[]) => {
    if (!row.length) return
    let x = 0
    const th = Math.max(...row.map((b) => b.titleH))
    const h = Math.max(...row.map((b) => b.h))
    // One height per row (04): the boards of a row stand as a set, their wires level between them.
    row.forEach((b, i) => {
      boards.push({ ...b, x, y: top + th, h: isTall(b) ? h : b.h })
      x += b.w + (i < row.length - 1 ? gapAfter(row, i) : 0)
    })
    total = Math.max(total, x)
    top += th + h + GAP_Y
  }
  let line: Board[] = []
  let used = 0
  for (const b of tall) {
    const gap = line.length ? gutter(view, line[line.length - 1].box, b.box, labelChars) : 0
    if (line.length && used + gap + b.w > width) {
      row(line)
      line = [b]
      used = b.w
      continue
    }
    used += gap + b.w
    line.push(b)
  }
  // Lists and meters stand in a column beside a single row of boards when there is room for them there (never
  // taller than the same boards stacked under the row); a list takes fewer cells to a row to fit.
  const sideGap = line.length && flat.length ? Math.max(...flat.map((f) => gutter(view, line[line.length - 1].box, f.box, labelChars))) : GAP_PLAIN
  const beside = width - used - sideGap
  const below = [...flat]
  flat.forEach((b, i) => {
    if (b.box.kind !== 'list' || b.w <= beside) return
    const fits = Math.floor((beside - PAD * 2 + b.valW) / (b.keyW + b.valW))
    if (fits >= 2 && fits < b.perRow) flat[i] = sizeBoard(view, b.box, part, 24, fits)
  })
  if (boards.length === 0 && line.length && flat.length && flat.every((b) => b.w <= beside)) {
    const x = used + sideGap
    row(line)
    let fy = 0
    for (const b of flat) {
      boards.push({ ...b, x, y: fy + b.titleH })
      fy += b.titleH + b.h + GAP_Y
    }
    total = Math.max(total, x + Math.max(...flat.map((b) => b.w)))
    top = Math.max(top, fy)
  } else {
    row(line)
    // Lists and meters: two short ones share a row when they fit.
    line = []
    used = 0
    for (const b of below) {
      const gap = line.length ? gutter(view, line[line.length - 1].box, b.box, labelChars) : 0
      if (line.length && (used + gap + b.w > width || line.length === 2)) {
        row(line)
        line = [b]
        used = b.w
        continue
      }
      used += gap + b.w
      line.push(b)
    }
    row(line)
  }
  const out = { boards, width: Math.max(total, 1), height: Math.max(top - GAP_Y + 12, 1), labelChars }
  if (!byWidth) layouts.set(view, (byWidth = new Map()))
  byWidth.set(key, out)
  return out
}

/** A value plate's height for a key slab `slabH` high and a value of `lines` lines. */
export const plateHeight = (slabH: number, lines: number) => Math.max(slabH - 6, lines * 20 + 8)

/** Narrower than this (the phone), the boards stand in one column with a wire lane down their left. */
export const COLUMN_BELOW = 560
/** The column's wire lane, left of the boards, and the gap between two boards where the wires' labels stand. */
export const COLUMN_LANE = 34
const COLUMN_GAP = 64

/** The phone (DESIGN.md 04 on a phone): every board in one column, as wide as the stage allows, a lane for the wires. */
function columnLayout(view: InsideView, width: number, part: string, key: string): BoardLayout {
  const room = width - COLUMN_LANE - 9
  const boards: Board[] = []
  let top = 0
  let total = 0
  for (const box of view.boxes) {
    let b = sizeBoard(view, box, part)
    for (let guard = 0; guard < 12 && b.w > room && (box.kind === 'table' || box.kind === 'vars') && b.valChars > VAL_FLOOR; guard++)
      b = sizeBoard(view, box, part, b.valChars - 2)
    if (b.w > room) b = sizeBoard(view, box, part, b.valChars, 6, Math.max(120, room))
    boards.push({ ...b, x: COLUMN_LANE, y: top + b.titleH })
    total = Math.max(total, COLUMN_LANE + b.w)
    top += b.titleH + b.h + COLUMN_GAP
  }
  const out = { boards, width: Math.max(total, 1), height: Math.max(top - COLUMN_GAP + 12, 1), labelChars: LABEL_CHARS[1], column: true }
  let byWidth = layouts.get(view)
  if (!byWidth) layouts.set(view, (byWidth = new Map()))
  byWidth.set(key, out)
  return out
}

/** Where an item stands on its board at one step, and the lines its key and value are drawn in. */
export interface Slot {
  item: ShownItem
  x: number
  y: number
  w: number
  h: number
  keyLines: string[]
  valLines: string[]
  /** table and vars: where the value plate starts and how wide it is. */
  plateX: number
  plateW: number
}

/** Every item of a board at one step, placed. Gone items keep their place, so the learner sees what left. */
export function slotsOf(board: Board, items: ShownItem[]): Slot[] {
  const { box } = board
  if (box.kind === 'table' || box.kind === 'vars') {
    return items.map((item, i) => {
      const x = board.x + PAD
      // A slab stands where its row's tallest plate leaves room above it.
      const y = board.y + PAD + 4 + i * board.rowH + Math.max(0, board.plateH - board.slabH) / 2
      return { item, x, y, w: board.keyW, h: board.slabH, keyLines: wrapText(item.text, board.keyChars), valLines: item.sub === undefined ? [] : wrapText(item.sub, board.valChars), plateX: x + board.keyW + 16, plateW: board.valW }
    })
  }
  if (box.kind === 'list') {
    return items.map((item, i) => {
      const col = i % board.perRow
      const r = Math.floor(i / board.perRow)
      const x = board.x + PAD + col * (board.keyW + board.valW)
      const y = board.y + PAD + r * board.rowH
      return { item, x, y, w: board.keyW, h: board.slabH, keyLines: wrapText(item.text, board.keyChars), valLines: item.sub ? wrapText(item.sub, board.keyChars) : [], plateX: 0, plateW: 0 }
    })
  }
  if (box.kind === 'ring') {
    const cx = board.x + board.w / 2
    const cy = board.y + board.h / 2
    const r = board.valW
    return items.map((item) => {
      const a = (((item.at ?? 0) - 90) * Math.PI) / 180
      const w = board.keyW
      return { item, x: cx + r * Math.cos(a) - w / 2, y: cy + r * Math.sin(a) - 15, w, h: 30, keyLines: [item.text], valLines: [], plateX: 0, plateW: 0 }
    })
  }
  if (box.kind === 'tree') {
    const live = items.filter((i) => i.state !== 'gone')
    const roots = live.filter((i) => !i.parent || !live.some((x) => x.id === i.parent))
    const at = new Map<string, [number, number]>()
    let leaf = 0
    const pitch = board.keyW + 12
    const place = (node: ShownItem, depth: number, seen: Set<string>): number => {
      seen.add(node.id)
      const xs = live.filter((c) => c.parent === node.id && !seen.has(c.id)).map((c) => place(c, depth + 1, seen))
      const x = xs.length ? (xs[0] + xs[xs.length - 1]) / 2 : leaf++ * pitch
      at.set(node.id, [x, depth * board.rowH])
      return x
    }
    const seen = new Set<string>()
    roots.forEach((r) => place(r, 0, seen))
    for (const i of items) if (!at.has(i.id)) at.set(i.id, [leaf++ * pitch, 0])
    return items.map((item) => {
      const [x, y] = at.get(item.id)!
      return { item, x: board.x + PAD + x, y: board.y + PAD + y, w: board.keyW, h: board.slabH, keyLines: [item.text], valLines: [], plateX: 0, plateW: 0 }
    })
  }
  return []
}

/** The ids of the items a step is about: what it points at and what is wrong or about to go. Drawn in the highlighter. */
export const inPlay = (step: InsideStep | undefined) => new Set([...(step?.hi ?? []), ...(step?.bad ?? [])])

/** The key an ask is about: the last word of its label ("GET product:42" asks about "product:42"). */
export const askedKey = (label: string) => label.trim().split(/\s+/).pop() ?? ''

/**
 * What a step looked for and did not find (DESIGN.md 04, "Looked for, not there"): an ask whose answer, from the same
 * box, is nothing (nil, null, not found), about a key the box does not hold. Drawn dashed in that box.
 */
export function lookedFor(view: InsideView, at: number): { box: string; key: string }[] {
  const step = view.steps[at]
  const flow = step?.flow ?? []
  const now = insideStates(view)[at] ?? {}
  return flow
    .filter((f) => f.kind === 'ask')
    .filter((f) => flow.some((g) => g.kind === 'answer' && g.from === f.to && /^\(?(nil|null|none|undefined)\)?$|not found/i.test(g.label.trim())))
    .map((f) => ({ box: f.to, key: askedKey(f.label) }))
    .filter(({ box, key }) => {
      const items = now[box]
      return !!key && !(Array.isArray(items) && items.some((i) => i.text === key))
    })
}
