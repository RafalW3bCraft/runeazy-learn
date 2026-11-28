import { ComparisonTable } from './ComparisonTable'
import { MotionToken } from './MotionToken'
import { Storyboard } from './storyboard/Storyboard'
import { MobileDetail } from './MobileDetail'
import { useState, type ReactNode } from 'react'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'
import { markText, markTone, type BarsSpec, type DiagramSpec, type ExplainSpec, type GridSpec, type NodesSpec, type SequenceSpec, type SlotsSpec, type TimelineSpec, type Tone, type TreeNode, type TreeSpec } from '@runeazy/learn-content/lessons/explain/spec'
import { barsAt, gridAt, nodesAt, sequenceAt, slotsAt, timelineAt, treeAt } from './state'

/*
 * The renderers of the explainer kinds (spec.ts). Each lays its picture out itself in a 800 x 400 box, so an
 * explain.json never gives a position; what moves between steps slides (explain.css .xv-move).
 */

const W = 800
const H = 400
const t = (tone: Tone | undefined, fallback: Tone = 'plain') => `t-${tone ?? fallback}`

function Svg({ label, height = H, children }: { label: string; height?: number; children: ReactNode }) {
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="xv" role="img" aria-label={label}>
      <defs>
        <marker id="xk-head" viewBox="0 0 10 10" refX={9} refY={5} markerWidth={7} markerHeight={7} orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" className="xk-headfill" />
        </marker>
      </defs>
      {children}
    </svg>
  )
}

/** A line under the picture. */
const Note = ({ text, y = H - 14 }: { text?: string; y?: number }) =>
  text ? (
    <text x={W / 2} y={y} textAnchor="middle" className="xv-small xv-pop" key={text}>
      {text}
    </text>
  ) : null


/**
 * A label that stays inside a box `w` wide: the large size when it fits, the small one when only that fits, and
 * narrowed to the box when even the small one would not (about 11.5 and 9.2 units a bold character).
 */
function fit(text: string, w: number, rest = 'xv-strong xk-on') {
  const room = w - 10
  if (text.length * 11.5 <= room) return { className: `xv-label ${rest}` }
  if (text.length * 9.2 <= room) return { className: `xv-small ${rest}` }
  return { className: `xv-small ${rest}`, textLength: Math.max(10, room), lengthAdjust: 'spacingAndGlyphs' as const }
}

// ── sequence ─────────────────────────────────────────────────────────────

const ROW = 34
const MAX_MSGS = 8

function Sequence({ spec, step, singleView }: { spec: SequenceSpec; step: number; singleView?: boolean }) {
  const { actors } = spec.setup
  const s = sequenceAt(spec, step)
  const gap = (W - 160) / Math.max(1, actors.length - 1)
  const xOf = (id: string) => 80 + Math.max(0, actors.findIndex((a) => a.id === id)) * (actors.length > 1 ? gap : 0) + (actors.length === 1 ? W / 2 - 80 : 0)
  // When some scroll away, one row less is shown, so the "… earlier" line has a row of its own.
  const shown = s.msgs.slice(-(s.msgs.length > MAX_MSGS ? MAX_MSGS - 1 : MAX_MSGS))
  const hidden = s.msgs.length - shown.length
  const firstFresh = shown.findIndex(message => message.fresh)
  const noteWidth = s.note ? Math.max(240, Math.min(360, s.note.text.length * 10 + 16)) : 240
  const noteX = s.note ? Math.min(W - noteWidth - 10, Math.max(10, xOf(s.note.at) - noteWidth / 2)) : 10
  return (
    <Svg label={spec.title}>
      {actors.map((a) => (
        <g key={a.id}>
          <line x1={xOf(a.id)} y1={64} x2={xOf(a.id)} y2={H - 30} className="xk-life" />
          <rect x={xOf(a.id) - 62} y={16} width={124} height={40} rx={6} className={`xk-box ${t(s.mark[a.id])}`} />
          <text x={xOf(a.id)} y={42} textAnchor="middle" {...fit(a.label, 124)}>
            {a.label}
          </text>
        </g>
      ))}
      {hidden > 0 && (
        <text x={W / 2} y={78} textAnchor="middle" className="xv-small">
          … {hidden} earlier
        </text>
      )}
      {shown.map((m, i) => {
        const y = (hidden ? 96 + ROW : 96) + i * ROW
        const x1 = xOf(m.from)
        const x2 = xOf(m.to)
        const tone = m.tone ?? (m.fresh ? 'now' : 'plain')
        const end = x2 + (x2 > x1 ? -4 : 4)
        if (x1 === x2)
          return (
            <g key={`${i}-${m.label}-${hidden}`} className={m.fresh ? 'xv-pop' : undefined}>
              <path d={`M${x1} ${y - 8} h36 v14 h-34`} className={`xk-msg ${t(tone)} ${m.fresh ? 'is-fresh' : ''}`} markerEnd="url(#xk-head)" />
              {m.fresh && <MotionToken path={`M${x1} ${y - 8} h36 v14 h-34`} delay={singleView ? (i - firstFresh) * 1.06 : 0} packet={singleView} tone={singleView ? tone : undefined} />}
              <text x={x1 + 44} y={y + 3} className={`xv-small ${m.fresh ? 'xv-strong' : ''}`}>
                {m.label}
              </text>
            </g>
          )
        return (
          <g key={`${i}-${m.label}-${hidden}`} className={m.fresh ? 'xv-pop' : undefined}>
            <line x1={x1} y1={y} x2={end} y2={y} className={`xk-msg ${t(tone)} ${m.fresh ? 'is-fresh' : ''}`} markerEnd="url(#xk-head)" />
            {m.fresh && <MotionToken path={`M ${x1} ${y} H ${end}`} delay={singleView ? (i - firstFresh) * 1.06 : 0} packet={singleView} tone={singleView ? tone : undefined} />}
            <text x={(x1 + x2) / 2} y={y - 7} textAnchor="middle" className={`xv-small xv-tag ${m.fresh ? 'xv-strong' : ''}`}>
              {m.label}
            </text>
          </g>
        )
      })}
      {s.note && (
        <g className="xv-pop" key={`${step}-note`}>
          <rect x={noteX} y={H - 46} width={noteWidth} height={32} rx={5} className="xk-note" />
          <text x={noteX + noteWidth / 2} y={H - 25} textAnchor="middle" {...fit(s.note.text, noteWidth, '')}>
            {s.note.text}
          </text>
        </g>
      )}
    </Svg>
  )
}

// ── nodes ────────────────────────────────────────────────────────────────

const NW = 116
const NH = 50

export function nodePlaces(spec: NodesSpec): Map<string, { x: number; y: number }> {
  const { nodes, layout = 'circle' } = spec.setup
  const at = new Map<string, { x: number; y: number }>()
  if (layout === 'tiers') {
    const tiers = [...new Set(nodes.map((n) => n.tier ?? 0))].sort((a, b) => a - b)
    tiers.forEach((tier, r) => {
      const row = nodes.filter((n) => (n.tier ?? 0) === tier)
      const y = tiers.length === 1 ? H / 2 - 10 : 50 + (r * (H - 110)) / (tiers.length - 1)
      row.forEach((n, i) => at.set(n.id, { x: ((i + 1) * W) / (row.length + 1), y }))
    })
  } else if (layout === 'row' || nodes.length <= 2) {
    nodes.forEach((n, i) => at.set(n.id, { x: ((i + 1) * W) / (nodes.length + 1), y: H / 2 - 20 }))
  } else {
    const r = Math.min(150, 60 + nodes.length * 14)
    nodes.forEach((n, i) => {
      const a = ((i * 360) / nodes.length - 90) * (Math.PI / 180)
      at.set(n.id, { x: W / 2 + r * 1.55 * Math.cos(a), y: H / 2 - 18 + r * Math.sin(a) })
    })
  }
  return at
}

/** Where a line from a to b leaves a's box (so arrows meet the boxes' edges, not their middles). */
function edge(a: { x: number; y: number }, b: { x: number; y: number }, pad = 6) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const k = Math.min(Math.abs(dx) > 0 ? (NW / 2 + pad) / Math.abs(dx) : Infinity, Math.abs(dy) > 0 ? (NH / 2 + pad) / Math.abs(dy) : Infinity)
  return { x: a.x + dx * k, y: a.y + dy * k }
}

/** A text's box at (x, baseline y), centred: about 9 units a character, 18 tall, at the small size. */
const textBox = (text: string, x: number, y: number) => ({ x1: x - (text.length * 9) / 2 - 4, x2: x + (text.length * 9) / 2 + 4, y1: y - 15, y2: y + 5 })
const hits = (a: { x1: number; x2: number; y1: number; y2: number }, b: { x1: number; x2: number; y1: number; y2: number }) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2

function Nodes({ spec, step, singleView }: { spec: NodesSpec; step: number; singleView?: boolean }) {
  const at = nodePlaces(spec)
  const s = nodesAt(spec, step)
  // What a label must keep clear of: every node with the badge under it, and the labels already placed.
  const taken = spec.setup.nodes.map((n) => {
    const p = at.get(n.id)!
    // A badge can be wider than its node: the wider of the two is taken.
    const half = Math.max(NW / 2, ((s.badge[n.id]?.length ?? 0) * 9) / 2) + 4
    return { x1: p.x - half, x2: p.x + half, y1: p.y - NH / 2 - 4, y2: p.y + NH / 2 + (s.badge[n.id] ? 24 : 4) }
  })
  const arrows = s.arrows.flatMap((ar, i) => {
    const p = at.get(ar.from)
    const q = at.get(ar.to)
    if (!p || !q) return []
    // Two arrows between the same pair, one each way: set apart so both show.
    const back = s.arrows.some((o) => o.from === ar.to && o.to === ar.from)
    const off = back ? 8 : 0
    const nx = -(q.y - p.y)
    const ny = q.x - p.x
    const len = Math.hypot(nx, ny) || 1
    const o = { x: (nx / len) * off, y: (ny / len) * off }
    const a = edge(p, q)
    const b = edge(q, p, 10)
    // A straight line that would run through another node bends round it instead.
    const blocked = [...at.entries()].some(([id, c]) => {
      if (id === ar.from || id === ar.to) return false
      for (let k = 1; k < 20; k++) {
        const x = a.x + ((b.x - a.x) * k) / 20
        const y = a.y + ((b.y - a.y) * k) / 20
        if (Math.abs(x - c.x) < NW / 2 + 6 && Math.abs(y - c.y) < NH / 2 + 6) return true
      }
      return false
    })
    const span = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const bow = blocked ? 0.55 * span : 0
    const ctrl = { x: (a.x + b.x) / 2 + (-(b.y - a.y) / span) * bow, y: (a.y + b.y) / 2 + ((b.x - a.x) / span) * bow }
    const along = (k: number) =>
      blocked ? { x: (1 - k) ** 2 * a.x + 2 * (1 - k) * k * ctrl.x + k ** 2 * b.x, y: (1 - k) ** 2 * a.y + 2 * (1 - k) * k * ctrl.y + k ** 2 * b.y } : { x: a.x + (b.x - a.x) * k + o.x, y: a.y + (b.y - a.y) * k + o.y }
    // The label: the first spot along the arrow (nearer the receiver first) and to either side of it that is clear
    // of the boxes and of the labels placed before it.
    let lx = 0
    let ly = 0
    if (ar.label) {
      const ux = -(b.y - a.y) / span
      const uy = (b.x - a.x) / span
      const spots: { x: number; y: number }[] = []
      for (const k of [0.6, 0.5, 0.4, 0.7, 0.3, 0.8, 0.2, 0.9]) {
        const c = along(k)
        // Beside a steep arrow (clear of the column of boxes it runs between), or above and below a flat one.
        const steep = Math.abs(b.y - a.y) > Math.abs(b.x - a.x)
        const side = (ar.label.length * 9) / 2 + 10
        for (const d of [0, 1, -1, 2.4, -2.4, 3.6, -3.6]) {
          const far = Math.abs(d) > 1 ? NW / 2 : 0
          spots.push(steep ? { x: c.x + Math.sign(d) * (side + far) * Math.sign(ux || 1), y: c.y + 5 } : { x: c.x + ux * d * 16, y: c.y + uy * d * 16 - 6 })
        }
      }
      const inside = (x: number, y: number) => {
        const box = textBox(ar.label!, x, y)
        return box.x1 >= 0 && box.x2 <= W && box.y1 >= 0 && box.y2 <= H
      }
      // The first clear spot; failing that, the one that covers least of what is already there.
      const covered = (sp: { x: number; y: number }) => {
        const b = textBox(ar.label!, sp.x, sp.y)
        return taken.reduce((sum, r) => sum + Math.max(0, Math.min(b.x2, r.x2) - Math.max(b.x1, r.x1)) * Math.max(0, Math.min(b.y2, r.y2) - Math.max(b.y1, r.y1)), 0)
      }
      const pick =
        spots.find((sp) => inside(sp.x, sp.y) && covered(sp) === 0) ??
        spots.filter((sp) => inside(sp.x, sp.y)).reduce((best, sp) => (covered(sp) < covered(best) ? sp : best), spots[0])
      lx = pick.x
      ly = pick.y
      taken.push(textBox(ar.label, lx, ly))
    }
    return [
      {
        key: `${step}-${i}`,
        tone: ar.tone,
        curve: blocked ? `M${a.x} ${a.y} Q${ctrl.x} ${ctrl.y} ${b.x} ${b.y}` : undefined,
        x1: a.x + o.x,
        y1: a.y + o.y,
        x2: b.x + o.x,
        y2: b.y + o.y,
        label: ar.label,
        lx,
        ly,
      },
    ]
  })
  return (
    <Svg label={spec.title}>
      {(spec.setup.links ?? []).map(([a, b], i) => {
        const p = at.get(a)
        const q = at.get(b)
        return p && q ? <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="xk-link" /> : null
      })}
      {arrows.map((g) => (
        <g key={g.key} className="xv-pop">
          {g.curve ? (
            <path d={g.curve} className={`xk-msg is-fresh ${t(g.tone, 'now')}`} markerEnd="url(#xk-head)" />
          ) : (
            <line x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} className={`xk-msg is-fresh ${t(g.tone, 'now')}`} markerEnd="url(#xk-head)" />
          )}
          <MotionToken path={g.curve ?? `M ${g.x1} ${g.y1} L ${g.x2} ${g.y2}`} packet={singleView} tone={singleView ? g.tone : undefined} />
        </g>
      ))}
      {spec.setup.nodes.map((n) => {
        const p = at.get(n.id)!
        const tone = s.state[n.id]
        return (
          <g key={n.id} className="xv-move" style={{ transform: `translate(${p.x - NW / 2}px, ${p.y - NH / 2}px)` }}>
            <rect width={NW} height={NH} rx={8} className={`xk-box ${t(tone)}`} />
            <text x={NW / 2} y={NH / 2 + 6} textAnchor="middle" {...fit(tone === 'off' ? `✕ ${n.label}` : n.label, NW)}>
              {tone === 'off' ? `✕ ${n.label}` : n.label}
            </text>
            {s.badge[n.id] && (
              <text x={NW / 2} y={NH + 17} textAnchor="middle" className="xv-small xv-pop" key={s.badge[n.id]}>
                {s.badge[n.id]}
              </text>
            )}
          </g>
        )
      })}
      {/* Arrow labels last, over everything: a box can never hide one. */}
      {arrows.map((g) =>
        g.label ? (
          <text key={`${g.key}-l`} x={g.lx} y={g.ly} textAnchor="middle" className="xv-small xv-tag xv-strong xv-pop">
            {g.label}
          </text>
        ) : null,
      )}
    </Svg>
  )
}

// ── slots ────────────────────────────────────────────────────────────────

function Slots({ spec, step }: { spec: SlotsSpec; step: number }) {
  const s = slotsAt(spec, step)
  const rows = spec.setup.rows
  const unavailableLabel = rows.filter(row => s.unavailable.includes(row.id)).map(row => row.label).join(', ')
  const rowH = Math.min(96, (H - 110) / rows.length)
  const top = 92 + Math.max(0, (H - 110 - rowH * rows.length) / 2)
  return (
    <Svg label={unavailableLabel ? `${spec.title}. Unavailable: ${unavailableLabel}` : spec.title}>
      {s.event && (
        <g className="xv-in" key={`${step}-ev`}>
          <rect x={W / 2 - 120} y={18} width={240} height={42} rx={21} className={`xk-chip ${t(markTone(s.event))}`} />
          <text x={W / 2} y={45} textAnchor="middle" {...fit(markText(s.event), 240)}>
            {markText(s.event)}
          </text>
        </g>
      )}
      {rows.map((row, r) => {
        const y = top + r * rowH
        const gap = 10
        const w = Math.min(84, (W - 210 - gap * (row.size - 1)) / row.size)
        const h = Math.min(64, rowH - 22)
        const items = s.rows[row.id] ?? []
        const unavailable = s.unavailable.includes(row.id)
        return (
          <g key={row.id} data-unavailable={unavailable || undefined}>
            <text x={30} y={y + h / 2 + (unavailable ? 0 : 6)} className="xv-label xv-strong">
              {row.label}
            </text>
            {unavailable && <text x={30} y={y + h / 2 + 18} className="xv-small slot-unavailable-label">Unavailable</text>}
            {Array.from({ length: row.size }, (_, i) => (
              <rect key={i} x={190 + i * (w + gap)} y={y} width={w} height={h} rx={6} className="xv-slot" />
            ))}
            {items.map((m, i) => {
              const text = markText(m)
              const over = i >= row.size
              return (
                <g key={`${row.id}-${text}`} className="xv-move" style={{ transform: `translate(${190 + Math.min(i, row.size) * (w + gap) + (over ? 14 : 0)}px, ${y + (over ? 12 : 0)}px)`, opacity: over ? 0.7 : 1 }}>
                  <rect width={w} height={h} rx={6} className={`xk-box ${t(markTone(m))}`} />
                  {/* Text wider than its slot is narrowed to fit (about 9 units a character at the small size). */}
                  <text x={w / 2} y={h / 2 + 6} textAnchor="middle" {...fit(text, w)}>
                    {text}
                  </text>
                </g>
              )
            })}
          </g>
        )
      })}
    </Svg>
  )
}

// ── bars ─────────────────────────────────────────────────────────────────

const fmt = (v: number) => (Number.isInteger(v) ? v.toLocaleString('en-US') : Math.abs(v) < 1 ? String(Number(v.toFixed(2))) : v.toFixed(Math.abs(v) < 10 ? 1 : 0))

function Bars({ spec, step }: { spec: BarsSpec; step: number }) {
  const s = barsAt(spec, step)
  const bars = spec.setup.bars
  const gap = Math.min(64, (H - 110) / bars.length)
  const top = 50 + Math.max(0, (H - 110 - gap * bars.length) / 2)
  return (
    <Svg label={spec.title}>
      {bars.map((b, i) => {
        const y = top + i * gap
        const v = s.values[b.id] ?? 0
        const len = Math.max(2, Math.min(1, v / (b.max || 1)) * 340)
        return (
          <g key={b.id}>
            <text x={40} y={y + 21} className="xv-label">
              {b.label}
            </text>
            <rect x={280} y={y} width={340} height={30} rx={4} className="xv-track" />
            <rect x={280} y={y} width={len} height={30} rx={4} className={`xk-bar ${t(s.tones[b.id], 'now')} xv-grow`} />
            {/* The value, with room for "10,486 req/s" before the edge. */}
            <text x={632} y={y + 21} {...fit(`${fmt(v)}${b.unit ? ` ${b.unit}` : ''}`, W - 632 + 6, 'xv-strong')}>
              {fmt(v)}
              {b.unit ? ` ${b.unit}` : ''}
            </text>
          </g>
        )
      })}
      <Note text={s.note} />
    </Svg>
  )
}

// ── grid ─────────────────────────────────────────────────────────────────

function Grid({ spec, step }: { spec: GridSpec; step: number }) {
  const s = gridAt(spec, step)
  const { cols, rows } = spec.setup
  const headW = 150
  const cw = (W - 40 - headW) / cols.length
  const rh = Math.min(46, (H - 110) / (rows.length + 1))
  const top = 30
  return (
    <Svg label={spec.title}>
      {spec.setup.rowHeading && <text x={24} y={top + rh / 2 + 6} className="xv-label xv-strong">{spec.setup.rowHeading}</text>}
      {cols.map((c, j) => (
        <text key={c} x={20 + headW + j * cw + cw / 2} y={top + rh / 2 + 6} textAnchor="middle" className="xv-label xv-strong">
          {c}
        </text>
      ))}
      {rows.map((r, i) => {
        const y = top + (i + 1) * rh
        return (
          <g key={r}>
            <text x={24} y={y + rh / 2 + 6} className="xv-label xv-strong">
              {r}
            </text>
            {cols.map((_, j) => {
              const m = s.cells[i]?.[j] ?? ''
              const text = markText(m)
              return (
                <g key={j}>
                  <rect x={20 + headW + j * cw + 3} y={y + 3} width={cw - 6} height={rh - 6} rx={4} className={text ? `xk-cell ${t(markTone(m))}` : 'xk-cell is-empty'} />
                  {text && (
                    <text x={20 + headW + j * cw + cw / 2} y={y + rh / 2 + 6} textAnchor="middle" {...fit(text, cw - 6, 'xk-on xv-pop')} key={text}>
                      {text}
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        )
      })}
      <Note text={s.note} />
    </Svg>
  )
}

// ── timeline ─────────────────────────────────────────────────────────────

function ticks(from: number, to: number): number[] {
  const span = to - from || 1
  const raw = span / 6
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((k) => k * p).find((k) => k >= raw) ?? raw
  const out: number[] = []
  for (let v = Math.ceil(from / step) * step; v <= to + 1e-9; v += step) out.push(Number(v.toFixed(6)))
  return out
}

function Timeline({ spec, step }: { spec: TimelineSpec; step: number }) {
  const s = timelineAt(spec, step)
  const { lanes, from, to, unit, cursorLabel = 'now' } = spec.setup
  const x0 = 170
  const x1 = W - 40
  const xOf = (v: number) => x0 + ((v - from) / (to - from || 1)) * (x1 - x0)
  const laneH = Math.min(70, (H - 90) / lanes.length)
  const top = 40
  const axisY = top + lanes.length * laneH + 10
  // Every label is placed in turn: inside its span when it fits there, else at the first spot above or below its
  // mark that is clear of every mark and every label placed before it, and never past the edges.
  const marks = s.events.map((e, i) => {
    const lane = Math.max(0, lanes.findIndex((l) => l.id === e.lane))
    const cy = top + lane * laneH + laneH / 2
    const x1 = xOf(e.at)
    let x2 = e.to !== undefined ? xOf(e.to) : x1
    // A later span laid over this one (a token "still valid" past a cut-off) hides its end: the label goes in what shows.
    // A later span laid right over this one (the same copy, now stale) hides it whole: its label goes with it.
    let covered = false
    if (e.to !== undefined)
      for (const o of s.events.slice(i + 1))
        if (o.lane === e.lane && o.to !== undefined) {
          if (o.at <= e.at && o.to >= e.to) covered = true
          else if (o.at > e.at && o.at < e.to) x2 = Math.min(x2, xOf(o.at))
        }
    return { cy, covered, box: e.to !== undefined ? { x1, x2, y1: cy - 15, y2: cy + 15 } : { x1: x1 - 10, x2: x1 + 10, y1: cy - 10, y2: cy + 10 } }
  })
  const taken = marks.filter((m) => !m.covered).map((m) => m.box)
  taken.push({ x1: 0, x2: x0 - 6, y1: 0, y2: H }, { x1: 0, x2: W, y1: axisY - 2, y2: H })
  // The "now" label, and labels that sit inside their spans, are where they are: the others keep clear of them.
  if (s.now !== undefined) taken.push(textBox('now', xOf(s.now), top - 16))
  s.events.forEach((e, i) => {
    const { box, cy } = marks[i]
    if (e.to !== undefined && e.label.length * 9 + 10 <= box.x2 - box.x1) taken.push(textBox(e.label, (box.x1 + box.x2) / 2, cy + 6))
  })
  const placed = s.events.map((e, i) => {
    const { cy, box, covered } = marks[i]
    const tone = e.tone ?? (e.fresh ? 'now' : 'plain')
    const half = (e.label.length * 9) / 2
    const mid = (box.x1 + box.x2) / 2
    const fits = e.to !== undefined && e.label.length * 9 + 10 <= box.x2 - box.x1
    if (covered) return { ...e, tone, cy, lx: mid, ly: cy + 6, fits: true, hidden: true }
    if (fits) return { ...e, tone, cy, lx: mid, ly: cy + 6, fits, hidden: false }
    const own = taken.indexOf(box)
    const ys = [cy - 18, cy + 30, cy - 36, cy + 48, cy - 54]
    // Straight above or below first; then nudged left or right of the mark.
    const xs = [0, -1, 1, -2, 2].map((d) => Math.min(W - half - 6, Math.max(x0 + half, mid + d * (half + 6))))
    let lx = xs[0]
    let ly = ys[0]
    found: for (const x of xs)
      for (const y of ys)
        if (y - 15 >= 0 && y + 5 <= axisY && !taken.some((r, k) => k !== own && hits(textBox(e.label, x, y), r))) {
          lx = x
          ly = y
          break found
        }
    taken.push(textBox(e.label, lx, ly))
    return { ...e, tone, cy, lx, ly, fits, hidden: false }
  })
  return (
    <Svg label={spec.title} height={axisY + 40}>
      {lanes.map((l, i) => (
        <g key={l.id}>
          <line x1={x0} y1={top + i * laneH + laneH / 2} x2={x1} y2={top + i * laneH + laneH / 2} className="xk-life" />
          <text x={24} y={top + i * laneH + laneH / 2 + 6} className="xv-label xv-strong">
            {l.label}
          </text>
        </g>
      ))}
      <line x1={x0} y1={axisY} x2={x1} y2={axisY} className="xk-axis" />
      {ticks(from, to).map((v) => (
        <g key={v}>
          <line x1={xOf(v)} y1={axisY} x2={xOf(v)} y2={axisY + 6} className="xk-axis" />
          <text x={xOf(v)} y={axisY + 24} textAnchor="middle" className="xv-small">
            {fmt(v)}
            {v === to ? ` ${unit}` : ''}
          </text>
        </g>
      ))}
      {placed.map((e, i) => (
        <g key={i} className={e.fresh ? 'xv-pop' : undefined}>
          {e.to !== undefined ? (
            <rect x={xOf(e.at)} y={e.cy - 15} width={Math.max(4, xOf(e.to) - xOf(e.at))} height={30} rx={5} className={`xk-box ${t(e.tone)}`} />
          ) : (
            <circle cx={xOf(e.at)} cy={e.cy} r={9} className={`xk-box ${t(e.tone)}`} />
          )}
        </g>
      ))}
      {/* Labels last, each where it was placed clear of the others (see `placed`). */}
      {placed.map((e, i) => (e.hidden ? null :
        <text key={`l${i}`} x={e.lx} y={e.ly} textAnchor="middle" className={e.fits ? 'xv-small xv-strong xk-on' : `xv-small xv-tag ${e.fresh || e.to !== undefined ? 'xv-strong' : ''}`}>
          {e.label}
        </text>
      ))}
      {s.now !== undefined && (
        <g className="xv-move" style={{ transform: `translateX(${xOf(s.now)}px)` }}>
          <line x1={0} y1={top - 10} x2={0} y2={axisY} className="xk-now" />
          <text x={0} y={top - 16} textAnchor="middle" className="xv-small xv-strong">
            {cursorLabel}
          </text>
        </g>
      )}
    </Svg>
  )
}

// ── tree ─────────────────────────────────────────────────────────────────

interface Placed {
  node: TreeNode
  x: number
  y: number
  parent?: { x: number; y: number }
}

export function placeTree(root: TreeNode): { placed: Placed[]; leaves: number; depth: number } {
  const leaves = (n: TreeNode): number => (n.children?.length ? n.children.reduce((k, c) => k + leaves(c), 0) : 1)
  const depthOf = (n: TreeNode): number => 1 + Math.max(0, ...(n.children ?? []).map(depthOf))
  const total = leaves(root)
  const depth = depthOf(root)
  const placed: Placed[] = []
  const levelH = Math.min(100, (H - 110) / Math.max(1, depth - 1))
  const walk = (n: TreeNode, start: number, level: number, parent?: { x: number; y: number }) => {
    const span = leaves(n)
    const x = 40 + ((start + span / 2) / total) * (W - 80)
    const y = 50 + level * levelH
    placed.push({ node: n, x, y, parent })
    let at = start
    for (const c of n.children ?? []) {
      walk(c, at, level + 1, { x, y })
      at += leaves(c)
    }
  }
  walk(root, 0, 0)
  return { placed, leaves: total, depth }
}

function Tree({ spec, step }: { spec: TreeSpec; step: number }) {
  const s = treeAt(spec, step)
  if (!s.tree) return <Svg label={spec.title}>{null}</Svg>
  const { placed, leaves } = placeTree(s.tree)
  const w = Math.min(112, (W - 80) / leaves - 10)
  return (
    <Svg label={spec.title}>
      {placed.map((p, i) => (p.parent ? <line key={`l${i}`} x1={p.parent.x} y1={p.parent.y + 20} x2={p.x} y2={p.y - 20} className="xk-link" /> : null))}
      {placed.map((p, i) => (
        <g key={`${i}-${p.node.label}`} className="xv-move" style={{ transform: `translate(${p.x - w / 2}px, ${p.y - 20}px)` }}>
          <rect width={w} height={40} rx={6} className={`xk-box ${t(p.node.tone)}`} />
          <text x={w / 2} y={26} textAnchor="middle" {...fit(p.node.label, w)}>
            {p.node.label}
          </text>
        </g>
      ))}
      <Note text={s.note} />
    </Svg>
  )
}

/** The picture of an explainer at a step. */
export function KindView({ spec, step, readable = false, singleView = false }: { spec: ExplainSpec; step: number; readable?: boolean; singleView?: boolean }) {
  const phone = useIsPhone()
  if (spec.kind === 'storyboard') return <Storyboard key={spec.idea + spec.title} spec={spec} step={step} />
  if (spec.kind === 'grid' && (spec.setup.layout || singleView)) return <ComparisonTable spec={spec} step={step} reveal={singleView} />
  if (phone && singleView) return <MobileDetail spec={spec} step={step} singleView />
  if (phone && readable) return <PhoneDiagram spec={spec} step={step} />
  if (phone && spec.mobileDetail) return <MobileDetail spec={spec} step={step} />
  return <Diagram spec={spec} step={step} singleView={singleView} />
}

/** The labels remain readable at phone sizes and the original drawing is always available at the same step. */
function PhoneDiagram({ spec, step }: { spec: DiagramSpec; step: number }) {
  const [details, setDetails] = useState(Boolean(spec.mobileDetail) || spec.kind === 'grid')
  return <div className="phone-diagram">
    {details ? <MobileDetail spec={spec} step={step} /> : <Diagram spec={spec} step={step} />}
    <button type="button" className="btn is-s" onClick={() => setDetails(!details)}>
      {details ? 'Show diagram' : 'Read diagram details'}
    </button>
  </div>
}

function Diagram({ spec, step, singleView }: { spec: DiagramSpec; step: number; singleView?: boolean }) {
  switch (spec.kind) {
    case 'sequence':
      return <Sequence spec={spec} step={step} singleView={singleView} />
    case 'nodes':
      return <Nodes spec={spec} step={step} singleView={singleView} />
    case 'slots':
      return <Slots spec={spec} step={step} />
    case 'bars':
      return <Bars spec={spec} step={step} />
    case 'grid':
      return <Grid spec={spec} step={step} />
    case 'timeline':
      return <Timeline spec={spec} step={step} />
    case 'tree':
      return <Tree spec={spec} step={step} />
  }
}
