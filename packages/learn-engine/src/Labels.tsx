import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { SceneEdge, SceneNode, Vec3 } from './types'
import { MODEL_FOOTPRINT, MODEL_HEIGHT } from './models'
import {
  LABEL_LEAD,
  labelBox,
  nearestOn,
  placeLabels,
  placeList,
  placeNote,
  type LabelPlan,
  type LabelSide,
  type Pt,
  type Rect,
  type Seg,
} from './lib/placement'
import { stageLayout, useStageParts } from './stage/stageLayout'
import { useFrameRects } from './stage/useFrameRects'
import { plain } from './lib/text'

/** Frames the camera must stay still before the stage is placed again: placement runs on rest, never every frame. */
const REST_FRAMES = 6
/** Every this many frames, the labels are measured again (their numbers change their width). */
const MEASURE_EVERY = 20

/** The DOM the projector moves: filled in by <StageMarks> through ref callbacks. */
export interface MarkRefs {
  labels: Map<string, HTMLElement>
  notes: Map<string, HTMLElement>
  veils: Map<string, HTMLElement>
  balloons: Map<string, HTMLElement>
  list: { current: HTMLElement | null }
  /** The notes' leaders, one <g> of a line and an arrow head per note. */
  leaders: Map<string, SVGGElement>
}

export const newMarkRefs = (): MarkRefs => ({ labels: new Map(), notes: new Map(), veils: new Map(), balloons: new Map(), list: { current: null }, leaders: new Map() })

/** Where each thing on the stage goes, as the last placement decided: offsets that follow the parts as the view moves. */
export interface StagePlan {
  mode: 'labels' | 'balloons'
  /** Per label: its side, its box's offset from its anchor, and where its leader meets it. */
  labels: Record<string, { side: LabelSide; dx: number; dy: number; lead: Pt }>
  /** Per note: its box's offset from its part's box. */
  notes: Record<string, { dx: number; dy: number }>
  /** The part list's box on a desktop stage with balloons (null: none, or no room). */
  list: Rect | null
  /** The balloon order: part ids, top of the stage first. */
  order: string[]
  /** How full the labels are (0 all their numbers, 1 one, 2 names only), as the placement had to make them. */
  fit: 0 | 1 | 2
}

export const NO_PLAN: StagePlan = { mode: 'labels', labels: {}, notes: {}, list: null, order: [], fit: 0 }

/** The anchor of a label on its side of a part's box (lib/placement.ts labelBox, without a slide). */
const anchorOf = (part: Rect, side: LabelSide): Pt => labelBox(part, side, 0, 0).anchor

/**
 * Runs inside the Canvas. Every frame it projects each part's box and moves the labels, notes, veils and balloons
 * with the parts by the offsets of the last plan (cheap: transforms only). When the camera has been still for a few
 * frames after a change (and after a resize, a new step, or labels changing size), it runs the placement pass of
 * lib/placement.ts and hands the new plan to <StageMarks> through `onPlan`.
 */
export function StageProjector({
  nodes,
  edges,
  positions,
  refs,
  plan,
  onPlan,
  phone,
  live,
  notes: noteKey,
}: {
  nodes: SceneNode[]
  edges: SceneEdge[]
  positions: Map<string, Vec3>
  refs: MarkRefs
  plan: StagePlan
  onPlan: (plan: StagePlan) => void
  phone: boolean
  /** The labels carry numbers (live steps): when they cannot all be placed, they first show fewer. */
  live: boolean
  /** The step's notes, as a key: a change places them again. */
  notes: string
}) {
  const gl = useThree((s) => s.gl)
  const rects = useFrameRects()
  const v = useMemo(() => new THREE.Vector3(), [])
  const parts = useRef(new Map<string, Rect>())
  const last = useRef({ x: NaN, y: NaN, z: NaN, zoom: NaN, w: 0, h: 0 })
  const still = useRef(0)
  const dirty = useRef(true)
  // The view moved or was resized since the last placement: labels may have room again for all their numbers.
  const moved = useRef(false)
  const frame = useRef(0)
  const sizes = useRef(new Map<string, { w: number; h: number }>())
  const planRef = useRef(plan)
  planRef.current = plan

  // Anything that changes what is on stage, or the rectangle it may use, asks for a new placement.
  const nodeKey = nodes.map((n) => n.id).join(',')
  const cam = rects.camera
  const camKey = cam ? `${Math.round(cam.left)},${Math.round(cam.top)},${Math.round(cam.width)},${Math.round(cam.height)}` : ''
  useEffect(() => {
    dirty.current = true
  }, [nodeKey, camKey, phone, live, noteKey, plan.fit, plan.mode])

  useFrame(({ camera, size }) => {
    frame.current++
    // 1. Each part's box on screen: its footprint and height, projected.
    for (const n of nodes) {
      const [hx, hz] = MODEL_FOOTPRINT[n.type]
      const h = MODEL_HEIGHT[n.type]
      let x0 = Infinity
      let y0 = Infinity
      let x1 = -Infinity
      let y1 = -Infinity
      for (const dx of [-hx, hx])
        for (const dz of [-hz, hz])
          for (const dy of [0, h]) {
            v.set(n.pos[0] + dx, n.pos[1] + dy, n.pos[2] + dz).project(camera)
            const px = ((v.x + 1) / 2) * size.width
            const py = ((1 - v.y) / 2) * size.height
            x0 = Math.min(x0, px)
            x1 = Math.max(x1, px)
            y0 = Math.min(y0, py)
            y1 = Math.max(y1, py)
          }
      // The corners of an upright box seen from above stand clear of the drawn part: trim them a little.
      const r = parts.current.get(n.id) ?? { x: 0, y: 0, w: 0, h: 0 }
      const tx = (x1 - x0) * 0.06
      const ty = (y1 - y0) * 0.06
      r.x = x0 + tx
      r.y = y0 + ty
      r.w = x1 - x0 - 2 * tx
      r.h = y1 - y0 - 2 * ty
      parts.current.set(n.id, r)
    }
    for (const id of [...parts.current.keys()]) if (!positions.has(id) || !nodes.some((n) => n.id === id)) parts.current.delete(id)

    // 2. Is the view still?
    const l = last.current
    const z = (camera as THREE.OrthographicCamera).zoom ?? 1
    if (l.x !== camera.position.x || l.y !== camera.position.y || l.z !== camera.position.z || l.zoom !== z || l.w !== size.width || l.h !== size.height) {
      last.current = { x: camera.position.x, y: camera.position.y, z: camera.position.z, zoom: z, w: size.width, h: size.height }
      still.current = 0
      dirty.current = true
      moved.current = true
    } else still.current++
    if (frame.current % MEASURE_EVERY === 0) {
      for (const [id, el] of refs.labels) {
        const was = sizes.current.get(id)
        if (!was || Math.abs(was.w - el.offsetWidth) > 3 || Math.abs(was.h - el.offsetHeight) > 3) dirty.current = true
      }
    }

    // 3. At rest after a change: place everything again.
    if (dirty.current && still.current >= REST_FRAMES) {
      dirty.current = false
      const next = place(size)
      if (next) onPlan(next)
    }

    // 4. Every frame: move what is placed with its part.
    const p = planRef.current
    for (const n of nodes) {
      const r = parts.current.get(n.id)
      if (!r) continue
      const label = refs.labels.get(n.id)
      const at = p.labels[n.id]
      if (label) {
        if (p.mode === 'labels' && at) {
          const a = anchorOf(r, at.side)
          label.style.transform = `translate(${Math.round(a.x + at.dx)}px, ${Math.round(a.y + at.dy)}px)`
        } else label.style.transform = 'translate(-9999px, -9999px)'
      }
      const veil = refs.veils.get(n.id)
      if (veil) veil.style.transform = `translate(${Math.round(r.x - r.w * 0.15)}px, ${Math.round(r.y - r.h * 0.12)}px)`
      if (veil) {
        veil.style.width = `${Math.round(r.w * 1.3)}px`
        veil.style.height = `${Math.round(r.h * 1.24)}px`
      }
      const balloon = refs.balloons.get(n.id)
      if (balloon) balloon.style.transform = `translate(${Math.round(r.x + r.w / 2)}px, ${Math.round(r.y + r.h * 0.18)}px) translate(-50%, -50%)`
      const note = refs.notes.get(n.id)
      const noteAt = p.notes[n.id]
      const leader = refs.leaders.get(n.id)
      if (note) {
        if (noteAt) {
          const box = { x: r.x + noteAt.dx, y: r.y + noteAt.dy, w: note.offsetWidth, h: note.offsetHeight }
          note.style.transform = `translate(${Math.round(box.x)}px, ${Math.round(box.y)}px)`
          note.style.visibility = 'visible'
          if (leader) drawLeader(leader, box, r)
        } else {
          note.style.visibility = 'hidden'
          if (leader) leader.style.visibility = 'hidden'
        }
      }
    }
  })

  /** The placement pass (lib/placement.ts) over what is on stage now. */
  function place(size: { width: number; height: number }): StagePlan | null {
    const canvas = gl.domElement.getBoundingClientRect()
    const cam = rects.camera
    const area: Rect = cam ? { x: cam.left - canvas.left, y: cam.top - canvas.top, w: cam.width, h: cam.height } : { x: 0, y: 0, w: size.width, h: size.height }
    const boxes = [...parts.current.values()].map((r) => ({ ...r }))
    const ids = nodes.filter((n) => n.label && parts.current.has(n.id)).map((n) => n.id)
    // Balloons are numbered from the top of the stage down (by each part's centre, so a tall part does not jump
    // ahead of a short one beside it), then in the scene's own order (Memcached Server 1 before Server 2).
    const sceneAt = new Map(ids.map((id, i) => [id, i]))
    const order = [...ids].sort((a, b) => {
      const ra = parts.current.get(a)!
      const rb = parts.current.get(b)!
      const dy = ra.y + ra.h / 2 - (rb.y + rb.h / 2)
      return Math.abs(dy) > 24 ? dy : sceneAt.get(a)! - sceneAt.get(b)!
    })
    const asks = ids.flatMap((id) => {
      const el = refs.labels.get(id)
      if (!el) return []
      const s = { w: el.offsetWidth, h: el.offsetHeight }
      sizes.current.set(id, s)
      return s.w ? [{ id, part: parts.current.get(id)!, w: s.w, h: s.h }] : []
    })
    const was = planRef.current
    if (moved.current && was.fit > 0) {
      moved.current = false
      return { ...was, fit: 0 }
    }
    moved.current = false
    const prefer = Object.fromEntries(Object.entries(was.labels).map(([id, at]) => [id, at.side]))
    // The wires as drawn: from the foot of one part to the foot of the next, outside both boxes.
    const wires: Seg[] = []
    for (const [a, b] of edges) {
      const ra = parts.current.get(a)
      const rb = parts.current.get(b)
      if (!ra || !rb) continue
      const s = clipWire({ x: ra.x + ra.w / 2, y: ra.y + ra.h * 0.75 }, { x: rb.x + rb.w / 2, y: rb.y + rb.h * 0.75 }, ra, rb)
      if (s) wires.push(s)
    }

    let labels: LabelPlan = placeLabels(asks, boxes, area, { phone, prefer, wires })
    // Live labels that find no room show fewer numbers first (one each, then names only), and only then balloons.
    if (labels.reason === 'no-room' && live && was.fit < 2) return { ...was, fit: (was.fit + 1) as 1 | 2 }
    if (labels.mode === 'labels' && asks.length < ids.length) labels = { mode: 'labels', places: {} }

    const placed: StagePlan['labels'] = {}
    const taken: Rect[] = []
    for (const [id, at] of Object.entries(labels.places)) {
      const anchor = anchorOf(parts.current.get(id)!, at.side)
      placed[id] = { side: at.side, dx: at.box.x - anchor.x, dy: at.box.y - anchor.y, lead: { x: anchor.x - at.box.x, y: anchor.y - at.box.y } }
      taken.push(at.box)
    }
    const balloons = labels.mode === 'balloons'
    // The part list beside the balloons, on a desktop stage (the phone lists them under the drawing).
    let list: Rect | null = null
    if (balloons && !phone && refs.list.current) {
      const el = refs.list.current
      // The list fills in once the balloons are numbered: measured at the next rest.
      if (!el.offsetWidth) dirty.current = true
      list = placeList(el.offsetWidth, el.offsetHeight, area, boxes)
      if (list) taken.push(list)
    }

    // Notes: near their part, off everything placed so far, leaders short and clear.
    const notes: StagePlan['notes'] = {}
    const leaders: Seg[] = []
    if (!phone)
      for (const [id, el] of refs.notes) {
        const r = parts.current.get(id)
        if (!r || !el.offsetWidth) continue
        const at = placeNote(r, el.offsetWidth, el.offsetHeight, { area, parts: boxes, boxes: taken, wires, leaders })
        if (!at) continue
        notes[id] = { dx: at.box.x - r.x, dy: at.box.y - r.y }
        taken.push(at.box)
        leaders.push(at.leader)
      }

    stageLayout.area = area
    stageLayout.parts = new Map([...parts.current].map(([id, r]) => [id, { ...r }]))
    stageLayout.boxes = taken
    stageLayout.wires = wires
    stageLayout.leaders = leaders
    stageLayout.balloons = balloons
    stageLayout.version++
    const names = new Map(nodes.map((n) => [n.id, n]))
    useStageParts.setState({
      balloons,
      parts: order.map((id, i) => ({ id, n: i + 1, name: plain(names.get(id)?.label ?? id), tech: names.get(id)?.tech })),
    })
    return { mode: labels.mode, labels: placed, notes, list, order, fit: was.fit }
  }
  return null
}

/** The stretch of the line from a to b that lies outside both boxes (a wire as drawn between two parts). */
function clipWire(a: Pt, b: Pt, ra: Rect, rb: Rect): Seg | null {
  const at = (t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  const within = (p: Pt, r: Rect) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h
  let t0 = 0
  let t1 = 1
  for (let i = 0; i <= 40 && within(at(t0), ra); i++) t0 = i / 40
  for (let i = 40; i >= 0 && within(at(t1), rb); i--) t1 = i / 40
  return t1 - t0 > 0.02 ? { a: at(t0), b: at(t1) } : null
}

/** Draw a note's leader: from the note's nearest point to its part, with a small head at the part. */
function drawLeader(g: SVGGElement, box: Rect, part: Rect) {
  const end = nearestOn(part, { x: box.x + box.w / 2, y: box.y + box.h / 2 })
  const start = nearestOn(box, end)
  const line = g.firstElementChild as SVGLineElement | null
  const head = g.lastElementChild as SVGPathElement | null
  g.style.visibility = 'visible'
  if (line) {
    line.setAttribute('x1', start.x.toFixed(1))
    line.setAttribute('y1', start.y.toFixed(1))
    line.setAttribute('x2', end.x.toFixed(1))
    line.setAttribute('y2', end.y.toFixed(1))
  }
  if (head) {
    const angle = Math.atan2(end.y - start.y, end.x - start.x)
    const tip = (d: number, a: number) => `${(end.x - Math.cos(angle + a) * d).toFixed(1)} ${(end.y - Math.sin(angle + a) * d).toFixed(1)}`
    head.setAttribute('d', `M${end.x.toFixed(1)} ${end.y.toFixed(1)}L${tip(8, 0.4)}L${tip(8, -0.4)}z`)
  }
}

/** The leader length each label side draws (stage.css), for the package's own sheet. */
export const LEADS = LABEL_LEAD
