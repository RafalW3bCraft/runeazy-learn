import { Edges, Line } from '@react-three/drei'
import { useMemo, type ReactNode } from 'react'
import * as THREE from 'three'
import type { NodeType, SceneNode, Vec3 } from '../types'
import { STAGE } from '../theme'
import { useStage } from '../host'
import { LogoPlate } from './LogoPlate'

/**
 * The parts, drawn like a technical illustration: flat faces in three quiet
 * tones, one crisp outline, and only the few details that make each shape
 * recognisable. No lighting, no textures: it reads the same at any zoom.
 */
interface Tone {
  top: string
  /** The face towards the lower left of the screen (+z). */
  left: string
  /** The face towards the lower right of the screen (+x). */
  right: string
  line: string
  /** Small signal details: lights, the bar on a screen. */
  accent: string
}

/** A failed part, on each sheet: the faces in the failure's soft tint, outlined in its colour (DESIGN.md 5, --bad). */
const DOWN: Record<'light' | 'dark', Tone> = {
  light: { top: '#fdf0f1', left: '#fbe0e2', right: '#f4c9cd', line: '#df3340', accent: '#df3340' },
  dark: { top: '#4a1f26', left: '#42191f', right: '#36141a', line: '#ff5466', accent: '#ff5466' },
}
const OUTLINE = 2

const flat = (color: string, attach: string) => <meshBasicMaterial key={attach} attach={attach} color={color} toneMapped={false} />

/** A box with flat-toned faces and an outline. */
function Slab({ size, position, tone, children }: { size: Vec3; position: Vec3; tone: Tone; children?: ReactNode }) {
  return (
    <mesh position={position}>
      <boxGeometry args={size} />
      {/* Box faces in order: +x, -x, +y, -y, +z, -z */}
      {[tone.right, tone.right, tone.top, tone.right, tone.left, tone.left].map((c, i) => flat(c, `material-${i}`))}
      <Edges color={tone.line} threshold={15} lineWidth={OUTLINE} />
      {children}
    </mesh>
  )
}

/** A flat rectangle drawn on a face. */
function Mark({ size, position, rotation = [0, 0, 0], color }: { size: [number, number]; position: Vec3; rotation?: Vec3; color: string }) {
  return (
    <mesh position={position} rotation={rotation}>
      <planeGeometry args={size} />
      <meshBasicMaterial color={color} toneMapped={false} />
    </mesh>
  )
}

/** A small round light drawn on the front (+z) face. */
function Light({ position, color }: { position: Vec3; color: string }) {
  return (
    <mesh position={position}>
      <circleGeometry args={[0.045, 20]} />
      <meshBasicMaterial color={color} toneMapped={false} />
    </mesh>
  )
}

/** A stack of rack units: app server, cache, worker, service, CDN edge. */
function Rack({ units, width, tone, tech }: { units: number; width: number; tone: Tone; tech?: string }) {
  const H = 0.4
  const GAP = 0.05
  const front = width / 2 + 0.004
  return (
    <group>
      {Array.from({ length: units }, (_, i) => {
        const y = H / 2 + i * (H + GAP)
        return (
          <group key={i}>
            <Slab size={[width, H, width]} position={[0, y, 0]} tone={tone} />
            <Mark size={[width * 0.42, 0.05]} position={[-width * 0.16, y + 0.06, front]} color={tone.line} />
            <Mark size={[width * 0.26, 0.05]} position={[-width * 0.24, y - 0.07, front]} color={tone.line} />
            <Light position={[width * 0.32, y, front]} color={tone.accent} />
          </group>
        )
      })}
      <LogoPlate tech={tech} position={[0, units * (H + GAP) - GAP + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} size={width * 0.6} ink={tone.line} plate={tone.left} />
    </group>
  )
}

/** A low, wide network box: load balancer, DNS server, gateway, rate limiter. */
function Appliance({ tone, tech }: { tone: Tone; tech?: string }) {
  const W = 1.9
  const H = 0.4
  const D = 1.2
  const front = D / 2 + 0.004
  return (
    <group>
      <Slab size={[W, H, D]} position={[0, H / 2, 0]} tone={tone} />
      {/* A row of network ports, and two status lights. */}
      {Array.from({ length: 4 }, (_, i) => (
        <group key={i} position={[-0.62 + i * 0.27, H / 2, front]}>
          <Mark size={[0.19, 0.17]} position={[0, 0, 0]} color={tone.line} />
          <Mark size={[0.13, 0.11]} position={[0, 0, 0.002]} color={tone.top} />
        </group>
      ))}
      <Light position={[0.56, H / 2, front]} color={tone.accent} />
      <Light position={[0.74, H / 2, front]} color={tone.accent} />
      <LogoPlate tech={tech} position={[-0.42, H + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} size={0.7} ink={tone.line} plate={tone.left} />
    </group>
  )
}

/** A laptop: the customer's browser. */
function Laptop({ tone }: { tone: Tone }) {
  return (
    <group>
      <Slab size={[1.3, 0.07, 0.86]} position={[0, 0.035, 0.12]} tone={tone} />
      <Mark size={[1.06, 0.4]} position={[0, 0.072, 0.02]} rotation={[-Math.PI / 2, 0, 0]} color={tone.left} />
      <Mark size={[0.34, 0.16]} position={[0, 0.072, 0.38]} rotation={[-Math.PI / 2, 0, 0]} color={tone.right} />
      <group position={[0, 0.07, -0.31]} rotation={[-0.28, 0, 0]}>
        <Slab size={[1.3, 0.84, 0.05]} position={[0, 0.42, 0]} tone={tone} />
        {/* The page on screen: a title bar, two lines of text and a picture. */}
        <Mark size={[1.14, 0.68]} position={[0, 0.42, 0.027]} color={tone.left} />
        <Mark size={[1.14, 0.1]} position={[0, 0.71, 0.028]} color={tone.line} />
        <Mark size={[0.5, 0.055]} position={[-0.28, 0.54, 0.028]} color={tone.right} />
        <Mark size={[0.36, 0.055]} position={[-0.35, 0.43, 0.028]} color={tone.right} />
        <Mark size={[0.3, 0.3]} position={[0.34, 0.4, 0.028]} color={tone.accent} />
      </group>
    </group>
  )
}

/** The stage is always seen from this direction, so a ball's outline is a circle facing it. */
const VIEW = new THREE.Vector3(1, 1, 1).normalize()
const VIEW_U = new THREE.Vector3(1, 0, -1).normalize()
const VIEW_V = new THREE.Vector3().crossVectors(VIEW, VIEW_U)
const ringAt = (centre: Vec3, r: number): Vec3[] =>
  Array.from({ length: 41 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2
    return [
      centre[0] + r * (Math.cos(a) * VIEW_U.x + Math.sin(a) * VIEW_V.x),
      centre[1] + r * (Math.cos(a) * VIEW_U.y + Math.sin(a) * VIEW_V.y),
      centre[2] + r * (Math.cos(a) * VIEW_U.z + Math.sin(a) * VIEW_V.z),
    ]
  })

/** One person: a round head on a tapered body, like the figure on a sign. */
function Person({ tone, position, lead }: { tone: Tone; position: Vec3; lead?: boolean }) {
  const TOP = 0.13
  const BASE = 0.24
  const H = 0.5
  const HEAD = 0.17
  const k = Math.SQRT1_2
  const head: Vec3 = [0, H + HEAD * 0.86, 0]
  return (
    <group position={position}>
      <mesh position={[0, H / 2, 0]}>
        <cylinderGeometry args={[TOP, BASE, H, 40]} />
        {flat(lead ? tone.accent : tone.left, 'material-0')}
        {flat(lead ? tone.accent : tone.top, 'material-1')}
        {flat(tone.right, 'material-2')}
      </mesh>
      <Line points={Array.from({ length: 41 }, (_, i) => [BASE * Math.cos((i / 40) * Math.PI * 2), 0.004, BASE * Math.sin((i / 40) * Math.PI * 2)] as Vec3)} color={tone.line} lineWidth={OUTLINE} />
      {[1, -1].map((side) => (
        <Line key={side} points={[[side * BASE * k, 0, -side * BASE * k], [side * TOP * k, H, -side * TOP * k]]} color={tone.line} lineWidth={OUTLINE} />
      ))}
      <mesh position={head}>
        <sphereGeometry args={[HEAD, 28, 20]} />
        <meshBasicMaterial color={lead ? tone.accent : tone.top} toneMapped={false} />
      </mesh>
      <Line points={ringAt(head, HEAD)} color={tone.line} lineWidth={OUTLINE} />
    </group>
  )
}

/** Where each person of a crowd stands: the back row first, so the ones in front are drawn over them. */
const SPOTS: Vec3[] = [
  [0.02, 0, 0.02],
  [-0.5, 0, 0.3],
  [0.3, 0, -0.5],
  [0.5, 0, 0.42],
  [-0.42, 0, -0.42],
]

/** A group of people: many customers at once. They stand as tall as the laptop they replace. */
function People({ tone, count = 5 }: { tone: Tone; count?: number }) {
  return (
    <group scale={1.1}>
      {SPOTS.slice(0, count).map((spot, i) => (
        <Person key={i} tone={tone} position={spot} lead={i === 0} />
      ))}
    </group>
  )
}

/** A rectangle with round corners, for the body and the screen of a phone. */
function roundRect(w: number, h: number, r: number) {
  const s = new THREE.Shape()
  const [x, y] = [-w / 2, -h / 2]
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false)
  s.lineTo(x + w, y + h - r)
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false)
  s.lineTo(x + r, y + h)
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false)
  s.lineTo(x, y + r)
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false)
  return s
}

/**
 * A phone lying on the floor with its screen up: the customer's app. An iPhone has round corners, the pill at
 * the top of its screen and Apple's mark; an Android phone has squarer corners, a round camera hole and the
 * Android robot.
 */
function Phone({ tone, os }: { tone: Tone; os: 'ios' | 'android' }) {
  const [W, H, D] = [0.78, 1.5, 0.09]
  const body = useMemo(() => new THREE.ExtrudeGeometry(roundRect(W, H, os === 'ios' ? 0.16 : 0.11), { depth: D, bevelEnabled: false, curveSegments: 10 }), [os])
  const screen = useMemo(() => new THREE.ShapeGeometry(roundRect(W - 0.1, H - 0.1, os === 'ios' ? 0.12 : 0.07), 10), [os])
  const island = useMemo(() => new THREE.ShapeGeometry(roundRect(0.24, 0.07, 0.035), 8), [])
  // Everything on the screen is drawn just above the glass.
  const glass = D + 0.003
  return (
    // Drawn upright and laid down: the top of the phone points away from the viewer.
    <group position={[0, 0, 0.15]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh geometry={body}>
        {flat(tone.top, 'material-0')}
        {flat(tone.right, 'material-1')}
        <Edges color={tone.line} threshold={30} lineWidth={OUTLINE} />
      </mesh>
      <mesh geometry={screen} position={[0, 0, glass]}>
        <meshBasicMaterial color={tone.left} toneMapped={false} />
      </mesh>
      {os === 'ios' ? (
        <mesh geometry={island} position={[0, H / 2 - 0.16, glass + 0.002]}>
          <meshBasicMaterial color={tone.line} toneMapped={false} />
        </mesh>
      ) : (
        <mesh position={[0, H / 2 - 0.15, glass + 0.002]}>
          <circleGeometry args={[0.04, 20]} />
          <meshBasicMaterial color={tone.line} toneMapped={false} />
        </mesh>
      )}
      {/* The maker's mark, as the app on screen. */}
      <LogoPlate tech={os === 'ios' ? 'apple' : 'android'} position={[0, 0.06, glass + 0.002]} size={0.44} ink={tone.line} plate={tone.left} />
      {/* Two lines of an app, and the bar at the bottom of the screen. */}
      <Mark size={[0.4, 0.05]} position={[0, -0.34, glass + 0.002]} color={tone.right} />
      <Mark size={[0.28, 0.05]} position={[0, -0.45, glass + 0.002]} color={tone.right} />
      <Mark size={[0.24, 0.03]} position={[0, -H / 2 + 0.1, glass + 0.002]} color={tone.line} />
    </group>
  )
}

/** Stacked discs: a database. */
function Discs({ tone, tech }: { tone: Tone; tech?: string }) {
  const R = 0.62
  const H = 0.32
  const GAP = 0.07
  // With the camera fixed on the diagonal, a cylinder's outline is two upright lines at these points.
  const edge = R * Math.SQRT1_2
  return (
    <group>
      {[0, 1, 2].map((i) => {
        const y = H / 2 + i * (H + GAP)
        return (
          <group key={i}>
            <mesh position={[0, y, 0]}>
              <cylinderGeometry args={[R, R, H, 48]} />
              {flat(tone.left, 'material-0')}
              {flat(tone.top, 'material-1')}
              {flat(tone.right, 'material-2')}
              <Edges color={tone.line} threshold={50} lineWidth={OUTLINE} />
            </mesh>
            {[1, -1].map((s) => (
              <Line key={s} points={[[s * edge, y - H / 2, -s * edge], [s * edge, y + H / 2, -s * edge]]} color={tone.line} lineWidth={OUTLINE} />
            ))}
          </group>
        )
      })}
      <LogoPlate tech={tech} position={[0, 3 * (H + GAP) - GAP + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} size={0.7} ink={tone.line} plate={tone.left} />
    </group>
  )
}

/** A tray of waiting messages: a queue. `backlog` is how many are waiting. */
function Tray({ tone, backlog = 0 }: { tone: Tone; backlog?: number }) {
  const shown = Math.min(8, Math.max(0, Math.round(backlog)))
  const note: Tone = { ...tone, top: '#fff6d6', left: '#ffe9a8', right: '#f7d774' }
  return (
    <group>
      <Slab size={[2, 0.16, 0.86]} position={[0, 0.08, 0]} tone={tone} />
      {Array.from({ length: shown }, (_, i) => (
        <Slab key={i} size={[0.13, 0.34, 0.6]} position={[0.82 - i * 0.23, 0.33, 0]} tone={note} />
      ))}
    </group>
  )
}

/** A cloud lying flat like a cut-out: the internet, or a managed service. */
function Cloud({ tone }: { tone: Tone }) {
  const geometry = useMemo(() => {
    const s = new THREE.Shape()
    s.moveTo(-0.75, -0.4)
    s.lineTo(0.75, -0.4)
    s.absarc(0.75, -0.05, 0.35, -Math.PI / 2, Math.PI / 2, false)
    s.absarc(0.3, 0.3, 0.42, 0, Math.PI * 0.85, false)
    s.absarc(-0.35, 0.22, 0.38, Math.PI * 0.25, Math.PI * 1.05, false)
    s.absarc(-0.75, -0.08, 0.32, Math.PI * 0.6, Math.PI * 1.5, false)
    return new THREE.ExtrudeGeometry(s, { depth: 0.28, bevelEnabled: false, curveSegments: 20 })
  }, [])
  return (
    <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
      {flat(tone.top, 'material-0')}
      {flat(tone.left, 'material-1')}
      <Edges color={tone.line} threshold={30} lineWidth={OUTLINE} />
    </mesh>
  )
}

const RACK: Partial<Record<NodeType, { units: number; width: number }>> = {
  server: { units: 3, width: 1.1 },
  service: { units: 3, width: 0.95 },
  worker: { units: 2, width: 1 },
  cdn: { units: 2, width: 1.1 },
  cache: { units: 2, width: 1.1 },
}

export function NodeModel({ node, failed, load, people }: { node: SceneNode; failed?: boolean; load?: number; people?: number }) {
  // A working part is drawn in the ink of the drawing (see STAGE in lib/theme); a failed one in red.
  const theme = useStage((s) => s.theme)
  const colors = STAGE[theme]
  const tone = useMemo<Tone>(
    () => (failed ? DOWN[theme] : { top: colors.faces[0], left: colors.faces[1], right: colors.faces[2], line: colors.ink, accent: colors.accent }),
    [failed, colors, theme],
  )
  const tech = node.tech
  switch (node.type) {
    case 'server':
    case 'service':
    case 'worker':
    case 'cdn':
    case 'cache':
      return <Rack {...RACK[node.type]!} tone={tone} tech={tech} />
    case 'loadbalancer':
    case 'dns':
    case 'gateway':
    case 'ratelimiter':
      return <Appliance tone={tone} tech={tech} />
    case 'client':
      // Many customers at once are people. One customer is a phone if the part is a phone app, and a laptop otherwise.
      if (people) return <People tone={tone} count={people} />
      return tech === 'ios' || tech === 'android' ? <Phone tone={tone} os={tech} /> : <Laptop tone={tone} />
    case 'database':
      return <Discs tone={tone} tech={tech} />
    case 'queue':
      return <Tray tone={tone} backlog={load} />
    case 'cloud':
      return <Cloud tone={tone} />
  }
}

/**
 * Half the width and depth of each model's footprint on the floor, in world units: with MODEL_HEIGHT, the box the
 * placement pass keeps labels, notes and the card off (lib/placement.ts).
 */
export const MODEL_FOOTPRINT: Record<NodeType, [halfX: number, halfZ: number]> = {
  server: [0.55, 0.55],
  service: [0.48, 0.48],
  worker: [0.5, 0.5],
  cdn: [0.55, 0.55],
  cache: [0.55, 0.55],
  loadbalancer: [0.95, 0.6],
  dns: [0.95, 0.6],
  gateway: [0.95, 0.6],
  ratelimiter: [0.95, 0.6],
  client: [0.65, 0.55],
  database: [0.62, 0.62],
  queue: [1, 0.43],
  cloud: [1.1, 0.75],
}

/** Top of each model, used to place labels and fit the camera. */
export const MODEL_HEIGHT: Record<NodeType, number> = {
  server: 1.3,
  service: 1.3,
  worker: 0.85,
  cdn: 0.85,
  cache: 0.85,
  loadbalancer: 0.4,
  dns: 0.4,
  gateway: 0.4,
  ratelimiter: 0.4,
  client: 0.9,
  database: 1.1,
  queue: 0.5,
  cloud: 0.28,
}
