import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { cameraBridge } from '@runeazy/learn-engine/FitCamera'
import { getTech, TECH, type Tech } from '@runeazy/learn-engine/tech'
import type { InsideBox, InsideStep, InsideView, Lesson } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { askedKey, boardLayout, CH, inPlay, insideStates, labelLines, LINE_H, plateHeight, lookedFor, shownItems, slotsOf, type Board, type BoardLayout, type Slot } from '../../lib/inside'
import { boxName, isNil } from '../../lib/touches'
import { plain } from '@runeazy/learn-engine/lib/text'

/** The product a board belongs to, by the name its label starts with ("Redis: ..."), else the part's own product. */
function techOf(box: InsideBox, partTech: string | undefined): Tech | undefined {
  const name = boxName(box).toLowerCase()
  const found = Object.values(TECH as Record<string, Tech>).find((t) => t.name.toLowerCase() === name)
  return found ?? getTech(partTech)
}

/** Board text stays 13 px or more on screen: 15 px drawn at no less than this scale (DESIGN.md 6, --t-board). */
const MIN_SCALE = 13 / 15
const SIDE = 9
const MARGIN = 18

/** A slab: a paper face with an ink outline and its two shaded sides, as the stage draws a part. */
function Slab({ x, y, w, h, className, depth = 6 }: { x: number; y: number; w: number; h: number; className?: string; depth?: number }) {
  return (
    <>
      <path className="b-side-l" d={`M${x} ${y + h}h${w}l${depth} ${depth}h${-w}z`} />
      <path className="b-side-r" d={`M${x + w} ${y}l${depth} ${depth}v${h}l${-depth} ${-depth}z`} />
      <rect className={cls('b-slab', className)} x={x} y={y} width={w} height={h} />
    </>
  )
}

/** Lines of text, centred or from the left, one 20 px row each, centred on `cy`. */
function Lines({ lines, x, cy, className, middle }: { lines: string[]; x: number; cy: number; className: string; middle?: boolean }) {
  const top = cy - ((lines.length - 1) * 20) / 2 + 5
  return (
    <text className={className} x={x} y={top} textAnchor={middle ? 'middle' : undefined}>
      {lines.map((l, i) => (
        <tspan key={i} x={x} dy={i ? 20 : 0}>
          {l}
        </tspan>
      ))}
    </text>
  )
}

/** One item of a table or of the variables: its key on a slab, its value on a plate tied to it. */
function Row({ s, hot, ghost }: { s: Slot; hot: boolean; ghost?: boolean }) {
  const cy = s.y + s.h / 2
  const nil = isNil(s.item.sub)
  return (
    <g className={cls(s.item.state === 'gone' && 'dp-gone', s.item.state === 'new' && 'dp-new')}>
      {s.valLines.length > 0 && <line className="b-tie" x1={s.x + s.w + 6} y1={cy} x2={s.plateX} y2={cy} />}
      {ghost ? <rect className="b-dash" x={s.x} y={s.y} width={s.w} height={s.h} /> : <Slab x={s.x} y={s.y} w={s.w} h={s.h} className={hot ? 'b-hi' : undefined} />}
      <Lines lines={s.keyLines} x={s.x + s.w / 2} cy={cy} className={cls('b-key', hot && 'is-hi', ghost && 'is-ghost')} middle />
      {s.valLines.length > 0 && (
        <>
          <rect className={cls('b-plate', hot && 'is-hi', ghost && 'is-ghost')} x={s.plateX} y={cy - plateHeight(s.h, s.valLines.length) / 2} width={s.plateW} height={plateHeight(s.h, s.valLines.length)} />
          <Lines lines={s.valLines} x={s.plateX + 12} cy={cy} className={cls('b-val', (nil || ghost) && 'is-nil')} />
        </>
      )}
    </g>
  )
}

/** A cell of a list, a node of a tree, a point on a ring: a slab with its text, and its second line under it. */
function Cell({ s, hot }: { s: Slot; hot: boolean }) {
  const lines = [...s.keyLines, ...s.valLines]
  return (
    <g className={cls(s.item.state === 'gone' && 'dp-gone', s.item.state === 'new' && 'dp-new')}>
      <Slab x={s.x} y={s.y} w={s.w} h={s.h} className={hot ? 'b-hi' : undefined} depth={5} />
      <text className={cls('b-key', hot && 'is-hi')} x={s.x + s.w / 2} y={s.y + s.h / 2 - ((lines.length - 1) * 18) / 2 + 5} textAnchor="middle">
        {lines.map((l, i) => (
          <tspan key={i} x={s.x + s.w / 2} dy={i ? 18 : 0} className={i >= s.keyLines.length ? cls('dp-cell-sub', isNil(l) && 'is-nil') : undefined}>
            {l}
          </tspan>
        ))}
      </text>
    </g>
  )
}

/** The links between a list's cells (one way or both) and a tree's branches. */
function Links({ board, slots }: { board: Board; slots: Slot[] }) {
  const live = slots.filter((s) => s.item.state !== 'gone')
  if (board.box.kind === 'list' && board.box.arrows)
    return (
      <>
        {live.slice(1).map((s, i) => {
          const a = live[i]
          if (Math.abs(a.y - s.y) > 1) return null
          return (
            <line
              key={s.item.id}
              className="b-flow dp-link"
              x1={a.x + a.w + 8}
              y1={a.y + a.h / 2}
              x2={s.x - 4}
              y2={s.y + s.h / 2}
              markerEnd="url(#dp-ah)"
              markerStart={board.box.arrows === 'both' ? 'url(#dp-ah)' : undefined}
            />
          )
        })}
      </>
    )
  if (board.box.kind === 'tree')
    return (
      <>
        {live.map((s) => {
          const up = live.find((p) => p.item.id === s.item.parent)
          return up ? <line key={s.item.id} className="b-ink" x1={up.x + up.w / 2} y1={up.y + up.h + 5} x2={s.x + s.w / 2} y2={s.y} /> : null
        })}
      </>
    )
  return null
}

function BoardView({ board, view, at, step, partTech }: { board: Board; view: InsideView; at: number; step: InsideStep | undefined; partTech?: string }) {
  const { box } = board
  const hot = inPlay(step)
  const items = shownItems(view, at, box.id)
  const ghosts = lookedFor(view, at).filter((g) => g.box === box.id)
  const all = [...items, ...ghosts.map((g) => ({ id: `?${g.key}`, text: g.key, sub: 'not here', state: 'same' as const, hi: false, bad: false }))]
  const slots = slotsOf(board, all)
  const tech = techOf(box, partTech)
  const tx = board.x
  const ty = board.y - board.titleH
  return (
    <g>
      <path className="b-side-l" d={`M${board.x} ${board.y + board.h}h${board.w}l${SIDE} ${SIDE}h${-board.w}z`} />
      <path className="b-side-r" d={`M${board.x + board.w} ${board.y}l${SIDE} ${SIDE}v${board.h}l${-SIDE} ${-SIDE}z`} />
      <rect className="b-slab b-board" x={board.x} y={board.y} width={board.w} height={board.h} />
      <g transform={`translate(${tx},${ty})`}>
        {tech && (
          <>
            <rect className="b-tile" x="-2" y="0" width="20" height="20" rx="2" />
            <svg x="1" y="3" width="14" height="14" viewBox="0 0 24 24" className="b-logo" style={{ ['--brand' as string]: tech.mark }} aria-hidden>
              <path d={tech.path} />
            </svg>
          </>
        )}
        <text className="b-title" x={tech ? 24 : 0} y="15">
          {board.titleLines.map((l, i) => (
            <tspan key={i} x={tech ? 24 : 0} dy={i ? LINE_H : 0}>
              {l}
            </tspan>
          ))}
        </text>
        {board.sub && (
          <text className="dp-sub" x="0" y={36 + (board.titleLines.length - 1) * LINE_H}>
            {board.sub}
          </text>
        )}
      </g>
      {box.kind === 'meter' && <Meter board={board} view={view} at={at} />}
      {box.kind === 'ring' && <circle className="b-ink" cx={board.x + board.w / 2} cy={board.y + board.h / 2} r={board.valW} />}
      <Links board={board} slots={slots} />
      {slots.map((s) =>
        box.kind === 'table' || box.kind === 'vars' ? (
          <Row key={s.item.id} s={s} hot={hot.has(s.item.id)} ghost={s.item.id.startsWith('?')} />
        ) : (
          <Cell key={s.item.id} s={s} hot={hot.has(s.item.id)} />
        ),
      )}
      {box.kind === 'list' && box.ends && (
        <>
          <text className="dp-sub" x={board.x + 18} y={board.y + board.h - 10}>
            {box.ends[0]}
          </text>
          <text className="dp-sub" x={board.x + board.w - 18} y={board.y + board.h - 10} textAnchor="end">
            {box.ends[1]}
          </text>
        </>
      )}
    </g>
  )
}

/** A meter: its number out of its most, and a bar; in the highlighter at the step that moves it. */
function Meter({ board, view, at }: { board: Board; view: InsideView; at: number }) {
  const box = board.box
  const now = boardValue(view, at, box.id)
  const was = at > 0 ? boardValue(view, at - 1, box.id) : now
  const max = box.max ?? Math.max(1, now)
  const w = board.w - 36
  const f = Math.max(0, Math.min(1, now / max))
  return (
    <g>
      <text className="b-val" x={board.x + 18} y={board.y + 24}>
        {now}
        {box.max !== undefined ? ` of ${box.max}` : ''}
        {box.unit ? ` ${box.unit}` : ''}
      </text>
      <rect className="b-plate" x={board.x + 18} y={board.y + 36} width={w} height={12} />
      <rect className={now !== was ? 'b-hi' : 'dp-fill'} x={board.x + 18} y={board.y + 36} width={w * f} height={12} />
    </g>
  )
}

const boardValue = (view: InsideView, at: number, box: string): number => {
  let v = 0
  for (let i = 0; i <= at && i < view.steps.length; i++) {
    const n = view.steps[i].set?.[box]
    if (typeof n === 'number') v = n
  }
  return v
}

/** The point an arrow meets a row of a board: the item asked about, the row written, or the board's middle. */
function rowY(board: Board, slots: Slot[], want: (s: Slot) => boolean): number {
  const s = slots.find(want)
  return s ? s.y + s.h / 2 : board.y + board.h / 2
}

/** Whether two boards stand side by side with no board between them: their wires cross the gutter between them. */
function sideBySide(boards: Board[], a: Board, b: Board): boolean {
  const sameRow = Math.abs(a.y - b.y) < 1
  const between = boards.some((o) => o !== a && o !== b && Math.abs(o.y - a.y) < 1 && o.x > Math.min(a.x, b.x) && o.x < Math.max(a.x, b.x))
  return sameRow && !between
}

/** How many wires of the busiest step of a view run under the boards (between boards not side by side). */
export function lanesOf(boards: Board[], view: InsideView, column?: boolean): number {
  if (column) return 0
  const byId = new Map(boards.map((b) => [b.box.id, b]))
  return view.steps.reduce((most, s) => {
    const n = (s.flow ?? []).filter((f) => {
      const a = byId.get(f.from)
      const b = byId.get(f.to)
      return a && b && a !== b && !sideBySide(boards, a, b)
    }).length
    return Math.max(most, n)
  }, 0)
}

/** A wire's label: its lines on a paper ground, the first line's baseline at `y`, centred on `x`. */
function WireLabel({ lines, x, y }: { lines: string[]; x: number; y: number }) {
  const w = lines.reduce((n, l) => Math.max(n, l.length), 0) * CH + 12
  return (
    <>
      <rect className="b-flbg" x={x - w / 2} y={y - 15} width={w} height={20 * lines.length} />
      <text className="b-fl" x={x} y={y} textAnchor="middle">
        {lines.map((l, i) => (
          <tspan key={i} x={x} dy={i ? 20 : 0}>
            {l}
          </tspan>
        ))}
      </text>
    </>
  )
}

/** The slots of every board at one step, looked-for keys included, by box id. */
function slotsAt(boards: Board[], view: InsideView, at: number): Map<string, Slot[]> {
  return new Map(
    boards.map((b) => {
      const ghosts = lookedFor(view, at).filter((g) => g.box === b.box.id)
      const items = [...shownItems(view, at, b.box.id), ...ghosts.map((g) => ({ id: `?${g.key}`, text: g.key, sub: 'not here', state: 'same' as const, hi: false, bad: false }))]
      return [b.box.id, slotsOf(b, items)]
    }),
  )
}

/**
 * The phone's column: each wire leaves its board's left side into the lane, runs up or down it, and enters the other
 * board from the left; its label stands in the gap above the lower of the two boards, asks first.
 */
function ColumnFlows({ boards, view, at, step }: { boards: Board[]; view: InsideView; at: number; step: InsideStep | undefined }) {
  const flow = step?.flow ?? []
  const hot = inPlay(step)
  const slotsBy = slotsAt(boards, view, at)
  const byId = new Map(boards.map((b) => [b.box.id, b]))
  const inGap = new Map<Board, number>()
  return (
    <>
      {flow.map((f, i) => {
        const a = byId.get(f.from)
        const b = byId.get(f.to)
        if (!a || !b || a === b) return null
        const key = askedKey(f.label)
        const asked = f.kind === 'ask' ? f : flow.find((g) => g.kind === 'ask' && g.from === f.to && g.to === f.from)
        const about = asked ? askedKey(asked.label) : key
        const ya = rowY(a, slotsBy.get(a.box.id) ?? [], (s) => (f.kind === 'ask' ? hot.has(s.item.id) : s.item.text === about))
        const yb = rowY(b, slotsBy.get(b.box.id) ?? [], (s) => (f.kind === 'ask' ? s.item.text === key : hot.has(s.item.id)))
        const lx = f.kind === 'ask' ? 8 : 20
        const lower = a.y > b.y ? a : b
        const n = inGap.get(lower) ?? 0
        inGap.set(lower, n + 1)
        const gapTop = lower.y - lower.titleH - 64 + SIDE
        return (
          <g key={i}>
            <path className={cls('b-flow', f.kind === 'answer' && 'is-back')} d={`M${a.x - 4} ${ya} H${lx} V${yb} H${b.x - 6}`} markerEnd="url(#dp-ah)" />
            <text className="b-fl" x={lx + 14} y={gapTop + 22 + 22 * n}>
              {f.kind === 'answer' ? `${f.label} (answer)` : f.label}
            </text>
          </g>
        )
      })}
    </>
  )
}

/**
 * The asks and answers of a step, as labelled arrows between the boards: asks solid, answers dashed. A label stands in
 * the gutter between the boards, never over one: an ask's above its arrow, an answer's beside its turn or under it.
 */
function Flows({ boards, view, at, step, labelChars, column }: { boards: Board[]; view: InsideView; at: number; step: InsideStep | undefined; labelChars: number; column?: boolean }) {
  const flow = step?.flow ?? []
  if (!flow.length) return null
  if (column) return <ColumnFlows boards={boards} view={view} at={at} step={step} />
  const hot = inPlay(step)
  const slotsBy = new Map(
    boards.map((b) => {
      const ghosts = lookedFor(view, at).filter((g) => g.box === b.box.id)
      const items = [...shownItems(view, at, b.box.id), ...ghosts.map((g) => ({ id: `?${g.key}`, text: g.key, sub: 'not here', state: 'same' as const, hi: false, bad: false }))]
      return [b.box.id, slotsOf(b, items)]
    }),
  )
  const byId = new Map(boards.map((b) => [b.box.id, b]))
  const lowest = Math.max(...boards.map((b) => b.y + b.h))
  let lane = 0
  return (
    <>
      {flow.map((f, i) => {
        const a = byId.get(f.from)
        const b = byId.get(f.to)
        if (!a || !b || a === b) return null
        const sa = slotsBy.get(f.from) ?? []
        const sb = slotsBy.get(f.to) ?? []
        const key = askedKey(f.label)
        const asked = f.kind === 'ask' ? f : flow.find((g) => g.kind === 'ask' && g.from === f.to && g.to === f.from)
        const askedAbout = asked ? askedKey(asked.label) : key
        const lines = labelLines(f.label, labelChars)
        const width = lines.reduce((n, l) => Math.max(n, l.length), 0) * CH + 12
        const right = a.x < b.x
        // The gutter's edges: the right side of the board on the left, and the face of the board on the right.
        const x1 = right ? a.x + a.w + SIDE + 4 : a.x - 4
        const x2 = right ? b.x - 6 : b.x + b.w + SIDE + 6
        const gl = Math.min(x1, x2)
        const gr = Math.max(x1, x2)
        let d: string
        let lx: number
        let ly: number
        if (sideBySide(boards, a, b)) {
          if (f.kind === 'ask') {
            const y = rowY(b, sb, (s) => s.item.text === key)
            d = `M${x1} ${y} H${x2}`
            lx = (gl + gr) / 2
            ly = y - 10 - 20 * (lines.length - 1)
          } else {
            const y1 = rowY(a, sa, (s) => s.item.text === askedAbout) + 14
            const y2 = rowY(b, sb, (s) => hot.has(s.item.id))
            // The way back turns down close to the board that asked; its label stands beside the turn when it fits
            // there, else under the arrow's last stretch, in the gutter.
            const mid = right ? x2 - 22 : x2 + 22
            d = `M${x1} ${y1} H${mid} V${y2} H${x2}`
            const room = Math.abs(x1 - mid) - 10
            if (width <= room && Math.abs(y2 - y1) >= 20 * lines.length + 6) {
              lx = mid + (right ? -1 : 1) * (width / 2 + 6)
              ly = (y1 + y2) / 2 + 5 - 10 * (lines.length - 1)
            } else {
              lx = (gl + gr) / 2
              ly = Math.max(y1, y2) + 24
            }
          }
        } else {
          // Not side by side: under the boards, a lane each.
          const y = lowest + 28 + 34 * lane++
          const ax = a.x + a.w / 2
          const bx = b.x + b.w / 2
          d = `M${ax} ${a.y + a.h + SIDE + 2} V${y} H${bx} V${b.y + b.h + SIDE + 4}`
          lx = (ax + bx) / 2
          ly = y - 6
          return (
            <g key={i}>
              <path className={cls('b-flow', f.kind === 'answer' && 'is-back')} d={d} markerEnd="url(#dp-ah)" />
              <WireLabel lines={[f.label]} x={lx} y={ly} />
            </g>
          )
        }
        return (
          <g key={i}>
            <path className={cls('b-flow', f.kind === 'answer' && 'is-back')} d={d} markerEnd="url(#dp-ah)" />
            <WireLabel lines={lines} x={lx} y={ly} />
          </g>
        )
      })}
    </>
  )
}

/**
 * The top and bottom, in drawing units, of what a step works on: the rows its wires leave and reach and its lit items;
 * with none, the boards it changes.
 */
function focusOf(boards: Board[], view: InsideView, at: number): [number, number] | null {
  const step = view.steps[at]
  const hot = inPlay(step)
  const slotsBy = slotsAt(boards, view, at)
  const keys = new Set((step?.flow ?? []).map((f) => askedKey(f.label)))
  const ys: number[] = []
  for (const b of boards)
    for (const s of slotsBy.get(b.box.id) ?? [])
      if (hot.has(s.item.id) || s.item.id.startsWith('?') || (keys.has(s.item.text) && (step?.flow ?? []).some((f) => f.to === b.box.id))) ys.push(s.y - 12, s.y + s.h + 12)
  if (!ys.length)
    for (const b of boards) if (step?.set?.[b.box.id] !== undefined) ys.push(b.y - b.titleH, b.y + b.h + SIDE)
  return ys.length ? [Math.min(...ys), Math.max(...ys)] : null
}

/** Describe the values and arrows that are drawn inside the SVG image. */
function boardDescription(view: InsideView, at: number) {
  const values = insideStates(view)[at]
  const labels = new Map(view.boxes.map(box => [box.id, box.label]))
  const boards = view.boxes.map(box => {
    const value = values[box.id]
    if (typeof value === 'number') return `${box.label} reads ${value}${box.unit ? ' ' + box.unit : ''}.`
    const entries = value.map(item => [item.text, item.sub].filter(Boolean).join(', '))
    return entries.length ? `${box.label} contains ${entries.join('. ')}.` : `${box.label} is empty.`
  })
  const flows = (view.steps[at].flow ?? []).map(f => `${labels.get(f.from)} ${f.kind === 'ask' ? 'asks' : 'answers'} ${labels.get(f.to)}: ${f.label}.`)
  return [...boards, ...flows].join(' ')
}

/**
 * Go deeper, Inside (04), the stage: the view's boxes as boards in the stage's materials, laid out under the caption
 * and over the key line, each with its product's logo tile and its title; the items of this step on them (in the
 * highlighter when in play, dashed when looked for and not there), and the step's asks and answers as arrows. Board
 * text is 15 px and is never drawn under 13 px: a view too big for the stage scrolls. Zoom and Fit work on it.
 */
export function InsideBoards({ lesson, view, at }: { lesson: Lesson; view: InsideView; at: number }) {
  const root = useRef<HTMLDivElement>(null)
  const descriptionId = useId()
  const [room, setRoom] = useState({ top: 0, bottom: 0, width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const part = lesson.scene.nodes.find((n) => n.id === view.part)
  const partName = plain(part?.label ?? view.part)
  const step = view.steps[at]

  // The room between the caption (as tall as its words) and the key line, followed as either changes.
  useLayoutEffect(() => {
    const el = root.current
    const stage = el?.closest('.stage')
    if (!el || !stage) return
    const measure = () => {
      const s = stage.getBoundingClientRect()
      const cap = stage.querySelector('.cap')
      const key = stage.querySelector('.keyline, .phone-visual-tools')
      const words = cap ? Array.from(cap.children).reduce((m, c) => Math.max(m, c.getBoundingClientRect().bottom), s.top) : s.top
      const top = Math.max(0, words - s.top) + 10
      const bottom = key ? s.bottom - key.getBoundingClientRect().top + 4 : 0
      setRoom((r) => (r.top === top && r.bottom === bottom && r.width === s.width && r.height === s.height ? r : { top, bottom, width: s.width, height: s.height }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(stage)
    const cap = stage.querySelector('.cap')
    if (cap) ro.observe(cap)
    const key = stage.querySelector('.keyline, .phone-visual-tools')
    if (key) ro.observe(key)
    return () => ro.disconnect()
  }, [view.id, at])

  // Zoom, Fit and the zoom readout of the key line work on the boards while they are on the stage.
  useEffect(() => {
    const keep = { zoomBy: cameraBridge.zoomBy, fit: cameraBridge.fit, fitAll: cameraBridge.fitAll }
    cameraBridge.zoomBy = (f) => setZoom((z) => Math.max(0.5, Math.min(3, z * f)))
    cameraBridge.fit = () => setZoom(1)
    cameraBridge.fitAll = () => setZoom(1)
    return () => void Object.assign(cameraBridge, keep)
  }, [])
  useEffect(() => setZoom(1), [view.id])

  const availW = Math.max(200, room.width - MARGIN * 2)
  const availH = Math.max(120, room.height - room.top - room.bottom)
  // Laid out for the stage as it is, and for the widest stage it can be drawn on at 13 px or more: whichever is drawn larger.
  // Room under the boards for the wires that run there, as many as the busiest step of the view has, so nothing jumps.
  const lanesH = (l: BoardLayout) => {
    const n = lanesOf(l.boards, view, l.column)
    return n ? 28 + 34 * (n - 1) + 4 : 0
  }
  // The phone's column scrolls: it fits the width only.
  const fitOf = (l: BoardLayout) => Math.min(1, availW / (l.width + SIDE + 4), l.column ? 1 : availH / (l.height + SIDE + 4 + lanesH(l)))
  // From the widest down: a narrower layout (more wrapped values) only when it is drawn clearly larger.
  let layout = boardLayout(view, availW / MIN_SCALE, partName)
  for (const k of [1.12, 1.08, 1.04, 1]) {
    const l = boardLayout(view, availW * k, partName)
    if (fitOf(l) > fitOf(layout) + 0.1) layout = l
  }
  const contentW = layout.width + SIDE + 4
  const contentH = layout.height + SIDE + 4 + lanesH(layout)
  const fit = fitOf(layout)
  const scale = Math.max(MIN_SCALE, fit) * zoom
  useEffect(() => {
    const el = cameraBridge.readout
    if (el) el.textContent = `${Math.round(scale * 100)}%`
  })
  const pad = 12
  // In the phone's column, the room scrolls to the boards this step works on (its wires' ends, its lit items).
  const roomRef = useRef<HTMLDivElement>(null)
  const focus = layout.column ? focusOf(layout.boards, view, at) : null
  const fy0 = focus ? (focus[0] + pad) * scale : 0
  const fy1 = focus ? (focus[1] + pad) * scale : 0
  useEffect(() => {
    const el = roomRef.current
    if (!el || fy1 <= fy0) return
    const h = el.clientHeight
    const top = Math.max(0, (fy0 + fy1) / 2 - h / 2)
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ top, behavior: still ? 'auto' : 'smooth' })
  }, [fy0, fy1])
  if (!room.width) return <div ref={root} className="dp-boards" />
  const svgWidth = (contentW + pad * 2) * scale
  const svgHeight = (contentH + pad * 2) * scale
  const scrollable = svgWidth > room.width || svgHeight > room.height - room.top - room.bottom
  return (
    <div ref={root} className="dp-boards">
      <svg className="dp-grid" aria-hidden>
        <defs>
          <pattern id="dp-lattice" width="56" height="97" patternUnits="userSpaceOnUse" patternTransform="skewX(-30)">
            <line className="b-grid" x1="0" y1="0" x2="0" y2="97" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#dp-lattice)" />
      </svg>
      <div ref={roomRef} className={cls('dp-room', layout.column && 'is-column')} style={{ top: room.top, bottom: room.bottom }}
        role="region" aria-label="Inside diagram" tabIndex={scrollable ? 0 : undefined}
        onKeyDown={e => {
          // Let the browser scroll the focused drawing with its arrows and Space.
          if (scrollable && (e.key.startsWith('Arrow') || e.key === ' ')) e.stopPropagation()
        }}>
        <svg
          className="dp-board-svg"
          width={svgWidth}
          height={svgHeight}
          viewBox={`${-pad} ${-pad} ${contentW + pad * 2} ${contentH + pad * 2}`}
          role="img"
          aria-label={`${view.title}, step ${at + 1}: ${step.title}`}
          aria-describedby={descriptionId}
        >
          <desc id={descriptionId}>{boardDescription(view, at)}</desc>
          <defs>
            <marker id="dp-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
              <path d="M0 1 9 5 0 9z" className="b-ah" />
            </marker>
          </defs>
          <g>
            {layout.boards.map((b) => (
              <BoardView key={b.box.id} board={b} view={view} at={at} step={step} partTech={part?.tech} />
            ))}
            <Flows boards={layout.boards} view={view} at={at} step={step} labelChars={layout.labelChars} column={layout.column} />
          </g>
        </svg>
      </div>
    </div>
  )
}
