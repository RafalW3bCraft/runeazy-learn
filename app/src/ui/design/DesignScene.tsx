import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { MapControls } from '@react-three/drei'
import * as THREE from 'three'
import { Edge } from '@runeazy/learn-engine/Edge'
import { FitCamera, ZoomReadout } from '@runeazy/learn-engine/FitCamera'
import { MODEL_HEIGHT } from '@runeazy/learn-engine/models'
import { Node } from '@runeazy/learn-engine/Node'
import { StageFloor } from '@runeazy/learn-engine/StageFloor'
import { gestureHold, StageGestures } from '@runeazy/learn-engine/StageGestures'
import type { SceneNode, Vec3 } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { freePlace, snap, type Design } from '../../lib/design'
import { STAGE } from '../../lib/theme'
import { useAppStore } from '../../store/useAppStore'
import { LogoTile } from '@runeazy/learn-engine/parts/LogoTile'
import { sceneBridge } from './canvasStore'

/** The camera always frames at least this much of the floor, so a design of two parts is not a close-up. */
const ROOM: SceneNode[] = [
  { id: 'corner-a', type: 'cloud', pos: [-5.5, 0, -3.5] },
  { id: 'corner-b', type: 'cloud', pos: [5.5, 0, 3.5] },
]
const nothing = () => {}
/** Half the width of the floor a part stands on, for its dashed box and the place a new part would land. */
const HALF = 1

/**
 * The design canvas in 3D (17): the floor of the topics' stages, in the sheet's own palette, with the designer's
 * parts on it, each named on a quiet label (its product's tile and its name) over a short leader. The selected part
 * has a dashed box round it and its label an ink ring; "Next part lands here" marks where the next part would land. A
 * part is dragged to move it and clicked to pick it; its name is double-clicked to change it. Parts from the strip
 * are dropped on the floor where they are let go.
 */
export const DesignScene = memo(function DesignScene({
  design,
  selected,
  linking,
  onPick,
  onClear,
  onMove,
  onRename,
  balloons,
}: {
  /** Numbered balloons in place of the labels (the phone: DESIGN 8, the crowded fallback); the names are listed under the drawing. */
  balloons?: boolean
  design: Design
  selected: string | null
  linking: boolean
  /** A click on a part (`shift`: Shift was held). */
  onPick: (id: string, shift: boolean) => void
  onClear: () => void
  onMove: (id: string, x: number, z: number) => void
  onRename: (id: string, name: string) => void
}) {
  const colors = STAGE[useAppStore((s) => s.theme)]
  const scene = useRef<HTMLDivElement>(null)
  const names = useRef(new Map<string, HTMLElement>())
  const box = useRef<HTMLElement>(null)
  const ghost = useRef<HTMLElement>(null)
  // The part being dragged, and where it is now: it only moves in the design when it is let go.
  const [drag, setDrag] = useState<{ id: string; x: number; z: number } | null>(null)
  const [naming, setNaming] = useState<string | null>(null)
  // The view follows the design as parts are added, until the designer moves it: then it is theirs.
  const [took, setTook] = useState(false)
  const takeView = useMemo(() => () => setTook(true), [])

  const nodes = useMemo<SceneNode[]>(() => design.parts.map((p) => ({ id: p.id, type: p.type, pos: [p.x, 0, p.z] as Vec3, label: p.name, tech: p.tech })), [design.parts])
  const framed = useMemo(() => [...nodes, ...ROOM], [nodes])
  const shown = useMemo(() => (drag ? nodes.map((n) => (n.id === drag.id ? { ...n, pos: [drag.x, 0, drag.z] as Vec3 } : n)) : nodes), [nodes, drag])
  const at = useMemo(() => new Map(shown.map((n) => [n.id, n.pos])), [shown])
  // Where a part from the strip lands when it is clicked rather than dragged: the free place nearest the middle.
  const next = useMemo(() => freePlace(design.parts), [design.parts])

  // What happens when a press on a part ends: a drag puts it down, a click picks it.
  const latest = useRef({ onPick, onMove })
  latest.current = { onPick, onMove }
  const handlers = useMemo(
    () => ({
      drag: (id: string, x: number, z: number) => setDrag((d) => (d && d.id === id && d.x === x && d.z === z ? d : { id, x, z })),
      drop: (id: string, moved: { x: number; z: number } | null, shift: boolean) => {
        setDrag(null)
        if (moved) return latest.current.onMove(id, moved.x, moved.z)
        latest.current.onPick(id, shift)
      },
    }),
    [],
  )

  // A picture of the design: the 3D exactly as drawn, and each name where it stands.
  useEffect(() => {
    sceneBridge.picture = () => {
      const canvas = scene.current?.querySelector('canvas')
      if (!canvas) return undefined
      const frame = canvas.getBoundingClientRect()
      const k = canvas.width / frame.width
      return {
        canvas,
        names: [...names.current.entries()].flatMap(([id, el]) => {
          const part = design.parts.find((p) => p.id === id)
          const r = el.getBoundingClientRect()
          return part ? [{ text: part.name, x: (r.left + r.width / 2 - frame.left) * k, y: (r.top + r.height / 2 - frame.top) * k }] : []
        }),
      }
    }
    return () => void (sceneBridge.picture = null)
  }, [design.parts])

  return (
    <div className={cls('scene design-scene', linking && 'is-linking')} ref={scene}>
      {/* The drawing is kept after each frame, so it can be saved as a picture. */}
      <Canvas orthographic dpr={[1, 2]} resize={{ offsetSize: true }} gl={{ preserveDrawingBuffer: true }} camera={{ position: [10, 10, 10], zoom: 40, near: 0.1, far: 200 }} onPointerMissed={onClear}>
        <MapControls makeDefault enableRotate={false} minZoom={10} maxZoom={220} zoomSpeed={1.6} zoomToCursor mouseButtons={{ LEFT: undefined, MIDDLE: undefined, RIGHT: undefined }} onStart={takeView} />
        <StageGestures onUse={takeView} />
        <FitCamera nodes={framed} auto={!took} />
        <StageFloor colors={colors} />
        {design.links.map((l) => {
          const from = at.get(l.from)
          const to = at.get(l.to)
          return from && to ? <Link key={`${l.from}-${l.to}`} from={from} to={to} color={colors.edge} /> : null
        })}
        <Parts nodes={shown} handlers={handlers} />
        <Marks points={shown} refs={names} selected={selected} box={box} ghost={ghost} next={next} />
        <Floor />
        <ZoomReadout />
      </Canvas>

      <div className="label-layer design-marks">
        <i className="selbox" ref={box} aria-hidden hidden={!selected} />
        <i className="ghost" ref={ghost} aria-hidden hidden={design.parts.length === 0}>
          <span>Next part lands here</span>
        </i>
        {design.parts.map((p, i) => (
          <div
            key={p.id}
            className={cls('pl is-quiet', selected === p.id && 'is-sel', balloons && 'is-bal')}
            ref={(el) => {
              if (el) names.current.set(p.id, el)
              else names.current.delete(p.id)
            }}
          >
            {balloons ? (
              <button type="button" className={cls('bal', selected === p.id && 'is-done')} aria-pressed={selected === p.id} aria-label={p.name} onClick={(e) => onPick(p.id, e.shiftKey)}>
                {i + 1}
              </button>
            ) : naming === p.id ? (
              <input
                className="pl-name design-rename"
                autoFocus
                defaultValue={p.name}
                maxLength={40}
                aria-label={`Name of ${p.name}`}
                onFocus={(e) => e.target.select()}
                onBlur={(e) => {
                  onRename(p.id, e.target.value)
                  setNaming(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') setNaming(null)
                  e.stopPropagation()
                }}
              />
            ) : (
              <button
                type="button"
                className="pl-name"
                aria-pressed={selected === p.id}
                onClick={(e) => onPick(p.id, e.shiftKey)}
                onDoubleClick={() => setNaming(p.id)}
                title="Click to select it, double-click to rename it"
              >
                <LogoTile tech={p.tech} name={p.name} size={18} />
                {p.name}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
})

/** Lends the rest of the canvas the floor under a point of the window, for a part dropped from the strip. */
function Floor() {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    const ray = new THREE.Raycaster()
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const hit = new THREE.Vector3()
    sceneBridge.floorAt = (x, y) => {
      const r = gl.domElement.getBoundingClientRect()
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null
      ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera)
      return ray.ray.intersectPlane(plane, hit) ? [snap(hit.x), snap(hit.z)] : null
    }
    return () => void (sceneBridge.floorAt = null)
  }, [camera, gl])
  return null
}

interface Handlers {
  drag: (id: string, x: number, z: number) => void
  drop: (id: string, moved: { x: number; z: number } | null, shift: boolean) => void
}

/** The parts, each of which can be picked up: pressing one and moving slides it over the floor under the pointer. */
function Parts({ nodes, handlers }: { nodes: SceneNode[]; handlers: Handlers }) {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null
  const tools = useMemo(() => ({ ray: new THREE.Raycaster(), floor: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit: new THREE.Vector3(), at: new THREE.Vector2() }), [])

  const pickUp = (node: SceneNode, start: PointerEvent) => {
    if (start.button !== 0) return
    // Where on the floor the pointer is.
    const floorAt = (e: PointerEvent) => {
      const box = gl.domElement.getBoundingClientRect()
      tools.at.set(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1)
      tools.ray.setFromCamera(tools.at, camera)
      return tools.ray.ray.intersectPlane(tools.floor, tools.hit) ? ([tools.hit.x, tools.hit.z] as const) : null
    }
    const grabbed = floorAt(start)
    if (!grabbed) return
    // The part keeps the same place under the pointer that it was taken hold of by.
    const off = [node.pos[0] - grabbed[0], node.pos[2] - grabbed[1]]
    let moved: { x: number; z: number } | null = null
    gestureHold.held = true
    if (controls) controls.enabled = false
    const move = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 5) return
      const p = floorAt(e)
      if (!p) return
      moved = { x: snap(p[0] + off[0]), z: snap(p[1] + off[1]) }
      gl.domElement.style.cursor = 'grabbing'
      handlers.drag(node.id, moved.x, moved.z)
    }
    const up = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      gestureHold.held = false
      if (controls) controls.enabled = true
      gl.domElement.style.cursor = ''
      handlers.drop(node.id, moved, start.shiftKey)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
  }

  return (
    <>
      {nodes.map((n) => (
        <group
          key={n.id}
          onPointerDown={(e) => {
            e.stopPropagation()
            pickUp(n, e.nativeEvent)
          }}
        >
          {/* The press is dealt with above: the part's own click would open the topics' inspector. */}
          <Node node={n} onPick={nothing} />
        </group>
      ))}
    </>
  )
}

/** An arrowhead lying on the floor, pointing along +z: turned to face the way its connection runs. */
const HEAD = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0.3, -0.19, 0, -0.12, 0.19, 0, -0.12]), 3))

/**
 * A connection: the stage's dashed line, with an arrowhead on it, so the design says which way requests go.
 * The arrowhead sits a little past the middle: at the far end it would be hidden behind the part it points at
 * whenever the line comes from behind.
 */
function Link({ from, to, color }: { from: Vec3; to: Vec3; color: string }) {
  const dx = to[0] - from[0]
  const dz = to[2] - from[2]
  return (
    <>
      <Edge from={from} to={to} color={color} />
      <mesh geometry={HEAD} position={[from[0] + dx * 0.56, 0.025, from[2] + dz * 0.56]} rotation={[0, Math.atan2(dx, dz), 0]}>
        <meshBasicMaterial color={color} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </>
  )
}

/** The screen box round a part's place on the floor, from its foot to the top of its model. */
function screenBox(x: number, z: number, height: number, camera: THREE.Camera, size: { width: number; height: number }, v: THREE.Vector3) {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const dx of [-HALF, HALF])
    for (const dz of [-HALF, HALF])
      for (const y of [0, height]) {
        v.set(x + dx, y, z + dz).project(camera)
        const sx = ((v.x + 1) / 2) * size.width
        const sy = ((1 - v.y) / 2) * size.height
        left = Math.min(left, sx)
        right = Math.max(right, sx)
        top = Math.min(top, sy)
        bottom = Math.max(bottom, sy)
      }
  return { left, top, width: right - left, height: bottom - top }
}

const place = (el: HTMLElement, vars: Record<string, number>) => {
  for (const [k, n] of Object.entries(vars)) el.style.setProperty(`--${k}`, String(Math.round(n * 10) / 10))
}

/**
 * Keeps the marks on the floor as the view moves: each label over the top of its part, the dashed box round the
 * selected one, and "Next part lands here" where the next part would land.
 */
function Marks({ points, refs, selected, box, ghost, next }: { points: SceneNode[]; refs: React.RefObject<Map<string, HTMLElement>>; selected: string | null; box: React.RefObject<HTMLElement | null>; ghost: React.RefObject<HTMLElement | null>; next: [number, number] }) {
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    for (const p of points) {
      const el = refs.current?.get(p.id)
      if (!el) continue
      v.set(p.pos[0], MODEL_HEIGHT[p.type] ?? 1, p.pos[2]).project(camera)
      place(el, { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height - 6 })
      el.style.visibility = 'visible'
    }
    const sel = selected ? points.find((p) => p.id === selected) : undefined
    if (box.current && sel) {
      const b = screenBox(sel.pos[0], sel.pos[2], MODEL_HEIGHT[sel.type] ?? 1, camera, size, v)
      place(box.current, { x: b.left, y: b.top, w: b.width, h: b.height })
    }
    if (ghost.current) {
      const b = screenBox(next[0], next[1], 0, camera, size, v)
      place(ghost.current, { x: b.left, y: b.top, w: b.width, h: b.height })
    }
  })
  return null
}
