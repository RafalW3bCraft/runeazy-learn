import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { MessageKind, Vec3, WalkPacket, Walkthrough } from './types'
import { MESSAGE, themeNow } from './theme'
import { messageKind } from './lib/messageKinds'
import { setNarration } from './lib/narration'
import { cardBoxAt, cardHolds, nearestOn, placeCard, type CardPlace, type Floor, type Pt } from './lib/placement'
import { stageLayout } from './stage/stageLayout'
import { useCardMessage } from './stage/NarrationCard'
import { stageHost } from './host'

/** The message keeps this far from the centre of a part, so it never travels over one. */
const INSET = 1.05
/** Height above the floor at which the token's position is taken. */
const HEIGHT = 0.06
/** Longest path a message may take, in connections. */
const MAX_HOPS = 6
/** Clear space, in pixels, between the token and the part it leaves or reaches. */
const GAP = 6
/** The token's size on screen (stage.css .tok). */
const TOKEN = 16
/** Seconds, at 1× speed. */
const DROP_TIME = 0.5
const FADE = 0.45
/** Where along the trip the card's place is tested (it must hold for the whole trip). */
const SAMPLES = [0, 0.25, 0.5, 0.75, 1]

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
/** The visitor asked for less motion: messages jump instead of gliding (DESIGN.md 7, Motion). */
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** On a phone the stage always uses the balloon fallback, the card's too (DESIGN.md 11). */
const onPhone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches

/** One connection of the route. */
interface Hop {
  from: string
  to: string
  ax: number
  az: number
  /** Unit direction of travel. */
  ux: number
  uz: number
  len: number
  /** How much of each end belongs to the parts. */
  inset: number
  rot: number
}

interface Flight {
  key: string
  packet: WalkPacket
  kind: MessageKind
  n: number
  hops: Hop[]
  /** Length of the route between the parts (the stretches under the parts are not travelled). */
  open: number
  elapsed: number
  duration: number
  dropping: number
  done: boolean
}

/** The DOM the walk moves: the token of the message in flight, its narration card, the card's leader, and the folded balloon. */
export interface WalkRefs {
  token: RefObject<HTMLElement | null>
  card: RefObject<HTMLElement | null>
  leader: RefObject<SVGLineElement | null>
  balloon: RefObject<HTMLElement | null>
}

/**
 * A message travelling in a walkthrough (an idea's scene, an example, a real system's walk). Its connection lights
 * up in its kind's colour with an arrow at the receiver's end, and its token (the kind's shape, DESIGN.md 5) moves
 * along it, the line filling in behind. The token starts at the edge of the sender and stops at the edge of the
 * receiver: it is never drawn over a part, and it steps round the parts' labels.
 *
 * The message carries its narration card (DESIGN.md 8): placed when it sets off and again whenever the stage is
 * placed anew, beside the message for the whole trip, else on free floor with a leader, else folded to a balloon
 * with its sentence sent to the strip (lib/narration.ts).
 *
 * One component lives for the whole example and moves things by hand, so sending a message never re-renders the stage.
 */
export function WalkPackets({
  walkthrough,
  positions,
  refs,
  labels,
}: {
  walkthrough: Walkthrough
  positions: Map<string, Vec3>
  refs: WalkRefs
  /** Label elements by part id, to mark sender and receiver as talking and to keep the token off them. */
  labels: Map<string, HTMLElement>
}) {
  const head = useRef<THREE.Mesh>(null)
  const paths = useRef<(THREE.Mesh | null)[]>([])
  const fills = useRef<(THREE.Mesh | null)[]>([])
  const flight = useRef<Flight | null>(null)
  const fade = useRef(0)
  // The card's place, and what it was placed against (the flight and the layout's version).
  const card = useRef<{ key: string; version: number; place: CardPlace; w: number; h: number } | null>(null)
  const tries = useRef(0)
  const a = useMemo(() => new THREE.Vector3(), [])
  const b = useMemo(() => new THREE.Vector3(), [])

  // Shared shapes lying on the floor: a strip one unit long, and an arrowhead pointing along +x.
  const strip = useMemo(() => new THREE.PlaneGeometry(1, 0.1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), [])
  const arrow = useMemo(() => {
    const shape = new THREE.Shape()
    shape.moveTo(0.26, 0)
    shape.lineTo(-0.12, 0.18)
    shape.lineTo(-0.12, -0.18)
    shape.closePath()
    return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2)
  }, [])
  useEffect(() => () => (strip.dispose(), arrow.dispose()), [strip, arrow])

  const material = (mesh: THREE.Object3D | null | undefined) => (mesh as THREE.Mesh | null | undefined)?.material as THREE.MeshBasicMaterial | undefined

  const talk = (id: string, role: 'from' | 'to' | null) => {
    const el = labels.get(id)
    if (!el) return
    if (role) el.dataset.talk = role
    else delete el.dataset.talk
  }
  const clearTalk = (f: Flight) => f.packet.path.forEach((id) => talk(id, null))
  const hideToken = () => {
    if (refs.token.current) refs.token.current.dataset.on = ''
  }
  /** No message to tell of: the card, its leader and the balloon go, and the strip is told. */
  const clearCard = () => {
    card.current = null
    hideToken()
    if (refs.card.current) refs.card.current.dataset.on = ''
    if (refs.balloon.current) refs.balloon.current.dataset.on = ''
    if (refs.leader.current) refs.leader.current.style.visibility = 'hidden'
    if (useCardMessage.getState().message) useCardMessage.setState({ message: null })
    setNarration(null)
  }

  const start = (packet: WalkPacket, key: string, step: number, sent: number) => {
    if (flight.current) clearTalk(flight.current)
    const ids = packet.path.filter((id) => positions.has(id)).slice(0, MAX_HOPS + 1)
    if (ids.length < 2) return
    const hops: Hop[] = ids.slice(1).map((to, i) => {
      const from = positions.get(ids[i])!
      const end = positions.get(to)!
      const len = Math.hypot(end[0] - from[0], end[2] - from[2]) || 1
      const ux = (end[0] - from[0]) / len
      const uz = (end[2] - from[2]) / len
      return { from: ids[i], to, ax: from[0], az: from[2], ux, uz, len, inset: Math.min(INSET, len * 0.32), rot: -Math.atan2(uz, ux) }
    })
    const open = hops.reduce((sum, h) => sum + h.len - 2 * h.inset, 0)
    const lessonId = stageHost().store.getState().lessonId ?? ''
    const kind = messageKind(packet, { topic: lessonId, walk: walkthrough.id, step, message: sent })
    const color = MESSAGE[themeNow()][kind]
    const el = refs.token.current
    if (el) el.dataset.kind = kind
    flight.current = {
      key,
      packet,
      kind,
      n: sent + 1,
      hops,
      open,
      elapsed: 0,
      // Long trips take longer, but not in proportion: nothing crawls and nothing teleports. With less motion, it jumps.
      duration: reducedMotion() ? 0.001 : Math.max(1.1, Math.min(2.8, 0.6 + open / 3.6)),
      dropping: 0,
      done: false,
    }
    // The card tells of this message from now on; it is placed once it shows it (see the frame loop).
    card.current = null
    useCardMessage.setState({ message: { key, n: sent + 1, kind, label: packet.label, sentence: packet.info } })
    fade.current = FADE
    ;[head.current, ...paths.current, ...fills.current].forEach((m) => material(m)?.color.set(color))
    for (let i = 0; i < MAX_HOPS; i++) {
      const h = hops[i]
      const path = paths.current[i]
      const fill = fills.current[i]
      if (fill) fill.visible = false
      if (!path) continue
      path.visible = Boolean(h)
      if (!h) continue
      // The whole route in a light tint: where this message is going.
      material(path)!.opacity = 0.3
      path.position.set(h.ax + h.ux * h.inset, 0.022, h.az + h.uz * h.inset)
      path.rotation.y = h.rot
      path.scale.x = h.len - 2 * h.inset
      if (fill) {
        material(fill)!.opacity = 1
        fill.position.copy(path.position).setY(0.025)
        fill.rotation.y = h.rot
      }
    }
    // An arrow at the far end, pointing at the receiver.
    const last = hops[hops.length - 1]
    if (head.current) {
      head.current.visible = true
      material(head.current)!.opacity = 1
      head.current.position.set(last.ax + last.ux * (last.len - last.inset), 0.028, last.az + last.uz * (last.len - last.inset))
      head.current.rotation.y = last.rot
    }
    talk(ids[0], 'from')
    talk(ids[ids.length - 1], 'to')
  }

  const finish = (f: Flight) => {
    f.done = true
    clearTalk(f)
    // The token stays where it landed, beside its card, until the next message sets off or the step is left.
    stageHost().store.getState().walkArrived()
  }

  // Leaving the example: put the labels back, and the card goes.
  useEffect(
    () => () => {
      if (flight.current) clearTalk(flight.current)
      hideToken()
      clearCard()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  /** Where the message is on screen, `progress` (0 to 1) of the way along its route. */
  const where = (f: Flight, progress: number, camera: THREE.Camera, size: { width: number; height: number }): Pt & { hop: number; rest: number } => {
    let rest = easeInOut(Math.min(1, Math.max(0, progress))) * f.open
    let hop = 0
    while (hop < f.hops.length - 1 && rest > f.hops[hop].len - 2 * f.hops[hop].inset) {
      rest -= f.hops[hop].len - 2 * f.hops[hop].inset
      hop++
    }
    const h = f.hops[hop]
    const span = h.len - 2 * h.inset
    const t = span > 0 ? Math.min(1, rest / span) : 1
    a.set(h.ax + h.ux * h.inset, HEIGHT, h.az + h.uz * h.inset).project(camera)
    b.set(h.ax + h.ux * (h.len - h.inset), HEIGHT, h.az + h.uz * (h.len - h.inset)).project(camera)
    const x0 = ((a.x + 1) / 2) * size.width
    const y0 = ((1 - a.y) / 2) * size.height
    const x1 = ((b.x + 1) / 2) * size.width
    const y1 = ((1 - b.y) / 2) * size.height
    const length = Math.hypot(x1 - x0, y1 - y0) || 1
    const dx = (x1 - x0) / length
    const dy = (y1 - y0) / length
    const half = TOKEN / 2
    const reach = Math.abs(dx) * half + Math.abs(dy) * half + GAP
    let from = reach
    let to = length - reach
    // A part's label can sit on the connection: the token stops short of the two labels as well.
    const stage = refs.token.current?.parentElement?.getBoundingClientRect()
    const blocked = (id: string) => {
      const label = labels.get(id)?.getBoundingClientRect()
      if (!label || !stage || !label.width) return null
      let lo = -Infinity
      let hi = Infinity
      for (const [p, d, min, max] of [
        [x0, dx, label.left - stage.left - half - GAP, label.right - stage.left + half + GAP],
        [y0, dy, label.top - stage.top - half - GAP, label.bottom - stage.top + half + GAP],
      ]) {
        if (Math.abs(d) < 1e-6) {
          if (p < min || p > max) return null
          continue
        }
        const t0 = (min - p) / d
        const t1 = (max - p) / d
        lo = Math.max(lo, Math.min(t0, t1))
        hi = Math.min(hi, Math.max(t0, t1))
      }
      return lo < hi ? { lo, hi } : null
    }
    const atSender = blocked(h.from)
    const atReceiver = blocked(h.to)
    if (atSender && atSender.hi > from && atSender.lo <= from) from = atSender.hi
    if (atReceiver && atReceiver.lo < to && atReceiver.hi >= to) to = atReceiver.lo
    if (to - from >= 6) {
      const at = from + (to - from) * t
      return { x: x0 + dx * at, y: y0 + dy * at, hop, rest }
    }
    // No room on the line: the token sits at the middle of the connection.
    return { x: x0 + dx * (length / 2), y: y0 + dy * (length / 2), hop, rest }
  }

  useFrame(({ camera, size }, delta) => {
    const state = stageHost().store.getState()
    const walk = stageHost().query(state).walk()
    const dt = Math.min(delta, 0.05) * state.speed
    const packet = walk.overview || !walk.moving ? undefined : walkthrough.steps[walk.step]?.packets?.[walk.sent]
    const key = `${walk.example}-${walk.step}-${walk.sent}`
    let f = flight.current

    if (packet && (!f || f.key !== key)) {
      start(packet, key, walk.step, walk.sent)
      f = flight.current
    } else if (!packet && f && !f.done && f.key === key && !walk.overview) {
      // Paused mid-flight: the message stays where it is, with its route and its card (02 paused on message 3).
    } else if (!packet && f && !f.done) {
      // The learner stepped back or jumped away mid-flight.
      f.done = true
      clearTalk(f)
      hideToken()
    }
    // The card stays with the last message until the next sets off, or the learner leaves the step.
    if (!packet && f && f.done && !f.key.startsWith(`${walk.example}-${walk.step}-`)) {
      flight.current = null
      f = null
      clearCard()
    }
    if (!packet && !f && card.current) clearCard()
    if (walk.overview && useCardMessage.getState().message) clearCard()

    // After a message lands, its highlight fades away.
    if ((!f || f.done) && fade.current > 0) {
      fade.current -= dt
      const k = Math.max(0, fade.current / FADE)
      for (const m of [...fills.current, ...paths.current, head.current]) {
        if (!m?.visible) continue
        material(m)!.opacity = (paths.current.includes(m) ? 0.3 : 1) * k
        if (k <= 0) m.visible = false
      }
    }
    if (!f) return

    if (!f.done && f.dropping <= 0 && packet) f.elapsed += dt
    const progress = f.done ? 1 : Math.min(1, f.elapsed / f.duration)
    const now = where(f, progress, camera, size)

    // The line fills in solid behind the message.
    if (!f.done)
      for (let i = 0; i < f.hops.length; i++) {
        const fill = fills.current[i]
        if (!fill) continue
        const g = f.hops[i]
        const drawn = i < now.hop ? g.len - 2 * g.inset : i === now.hop ? now.rest : 0
        fill.visible = drawn > 0.01
        if (fill.visible) fill.scale.x = drawn
      }

    const token = refs.token.current
    if (token && !f.done) {
      token.style.transform = `translate(${now.x.toFixed(1)}px, ${now.y.toFixed(1)}px) translate(-50%, -50%)`
      token.dataset.on = '1'
    }

    // The card: placed once it shows this message, again whenever the stage was placed anew, and again when the
    // message has travelled to where its place no longer holds (or, folded, now and then, in case a place opened).
    const cardEl = refs.card.current
    if (cardEl && cardEl.dataset.key === f.key && cardEl.offsetWidth) {
      const c = card.current
      const area = stageLayout.area
      const floor: Floor | null = area
        ? { area, parts: [...stageLayout.parts.values()], boxes: stageLayout.boxes, wires: stageLayout.wires, leaders: stageLayout.leaders }
        : null
      const fresh = !c || c.key !== f.key || c.version !== stageLayout.version
      const stale = !fresh && floor && !f.done && (c!.place.kind === 'fold' ? ++tries.current % 15 === 0 : !cardHolds(c!.place, now, c!.w, c!.h, floor))
      if (fresh || stale) {
        const w = cardEl.offsetWidth
        const h = cardEl.offsetHeight
        let place: CardPlace = { kind: 'fold' }
        if (floor && !onPhone()) {
          const prefer = c?.key === f.key && c.place.kind === 'side' ? c.place.side : undefined
          // Best: a place that holds for the rest of the trip. Else one that holds where the message is now.
          if (!f.done) place = placeCard(SAMPLES.map((t) => where(f!, progress + (1 - progress) * t, camera, size)), w, h, floor, prefer)
          if (place.kind === 'fold') place = placeCard([now], w, h, floor, prefer)
        }
        card.current = { key: f.key, version: stageLayout.version, place, w, h }
        cardEl.dataset.side = place.kind === 'side' ? place.side : place.kind
        if (place.kind === 'side') {
          cardEl.style.setProperty('--ay', `${(place.ay * 100).toFixed(0)}%`)
          cardEl.style.setProperty('--lead', `${place.lead}px`)
        }
        setNarration({ folded: place.kind === 'fold', message: f.n, sentence: f.packet.info })
      }
      const placed = card.current!
      const box = cardBoxAt(placed.place, now, placed.w, placed.h)
      const leader = refs.leader.current
      const balloon = refs.balloon.current
      if (box) {
        cardEl.style.transform = `translate(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px)`
        cardEl.dataset.on = '1'
        if (balloon) balloon.dataset.on = ''
      } else {
        cardEl.dataset.on = ''
        if (balloon) {
          balloon.style.transform = `translate(${now.x.toFixed(1)}px, ${now.y.toFixed(1)}px) translate(6px, -28px)`
          balloon.dataset.on = '1'
        }
      }
      if (leader) {
        if (placed.place.kind === 'floor' && box) {
          const s = nearestOn(box, now)
          leader.setAttribute('x1', s.x.toFixed(1))
          leader.setAttribute('y1', s.y.toFixed(1))
          leader.setAttribute('x2', now.x.toFixed(1))
          leader.setAttribute('y2', now.y.toFixed(1))
          leader.style.visibility = 'visible'
        } else leader.style.visibility = 'hidden'
      }
    }
    if (f.done) return

    if (f.dropping > 0) {
      // Refused: the token waits where it was stopped, then goes.
      f.dropping -= dt
      if (f.dropping <= 0) finish(f)
      return
    }
    if (f.elapsed >= f.duration) {
      if (f.packet.drop) f.dropping = reducedMotion() ? 0.001 : DROP_TIME
      else finish(f)
    }
  })

  return (
    <>
      <mesh ref={head} geometry={arrow} visible={false}>
        <meshBasicMaterial transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {Array.from({ length: MAX_HOPS }, (_, i) => (
        <group key={i}>
          <mesh ref={(m) => void (paths.current[i] = m)} geometry={strip} visible={false}>
            <meshBasicMaterial transparent opacity={0.3} depthWrite={false} toneMapped={false} />
          </mesh>
          <mesh ref={(m) => void (fills.current[i] = m)} geometry={strip} visible={false}>
            <meshBasicMaterial transparent depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </>
  )
}
