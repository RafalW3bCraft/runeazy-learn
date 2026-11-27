import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { SceneNode } from './types'
import { MODEL_HEIGHT } from './models'
import { useRegionInsets } from './useRegionInsets'
import { NO_INSETS } from './lib/stageRegion'
import { useStage } from './host'

const ISO_OFFSET = new THREE.Vector3(10, 10, 10)
/** Fraction of the stage the diagram should fill. */
const FILL = 0.8

/** Seconds the camera takes to glide to a new framing. */
const GLIDE = 0.9
/** Milliseconds of quiet after a window resize before the camera fits again. */
const RESIZE_QUIET = 150

/** The visitor asked for less motion: every move is a cut, not a glide. */
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

import { cameraBridge } from './cameraBridge'
export { cameraBridge } from './cameraBridge'


/** Zoom that reads as 100%. */
const BASE_ZOOM = 40

/** Keeps the zoom percentage shown by the view controls up to date, without re-rendering anything. */
export function ZoomReadout() {
  const last = useRef('')
  useFrame(({ camera }) => {
    const el = cameraBridge.readout
    if (!el) return
    const text = `${Math.round((camera.zoom / BASE_ZOOM) * 100)}%`
    if (text === last.current && el.textContent === text) return
    last.current = text
    el.textContent = text
  })
  return null
}

interface Goal {
  position: THREE.Vector3
  target: THREE.Vector3
  zoom: number
}

/** Where the isometric camera must be so these parts fill the stage. Exported for tests. */
/** Room the part labels take above the parts (a label stands over its part), in pixels, when labels are drawn. */
export const LABEL_ROOM = { top: 64, fill: 0.9 }

/**
 * `labels`: the part labels are drawn (the desktop frame): the box framed is the parts plus the room their labels take
 * above them, so the drawing with its labels fills the camera rectangle (DESIGN.md 2) instead of the parts alone
 * sitting low in it.
 */
export function frame(nodes: SceneNode[], size: { width: number; height: number }, top: number, bottom: number, leftInset = 0, rightInset = 0, labels = false): Goal {
  const INSET = { top, bottom, left: leftInset, right: rightInset }
  const probe = new THREE.OrthographicCamera(-size.width / 2, size.width / 2, size.height / 2, -size.height / 2, 0.1, 200)
  // Centre on the bounding box (not the average), so lopsided layouts stay framed.
  const box = new THREE.Box3()
  nodes.forEach((n) => box.expandByPoint(new THREE.Vector3(...n.pos)))
  const center = box.getCenter(new THREE.Vector3())
  probe.position.copy(center).add(ISO_OFFSET)
  probe.lookAt(center)
  probe.updateProjectionMatrix()
  probe.updateMatrixWorld()

  // Project every part (base and label height) at zoom 1 to measure the diagram on screen.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  const v = new THREE.Vector3()
  for (const n of nodes) {
    for (const h of [0, MODEL_HEIGHT[n.type] + 1]) {
      for (const dx of [-1, 1]) {
        v.set(n.pos[0] + dx, n.pos[1] + h, n.pos[2] - dx).project(probe)
        minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x)
        minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y)
      }
    }
  }
  const w = ((maxX - minX) / 2) * size.width
  const h = ((maxY - minY) / 2) * size.height
  const freeH = size.height - INSET.top - INSET.bottom
  const freeW = Math.max(120, size.width - INSET.left - INSET.right)
  // The upper limit keeps a close-up on one part from filling the whole stage: its neighbours stay in view.
  const room = labels ? LABEL_ROOM.top : 0
  const fill = labels ? LABEL_ROOM.fill : FILL
  const zoom = Math.max(10, Math.min(70, fill * Math.min(freeW / w, Math.max(40, freeH - room) / h)))

  // Isometric projection means the world-space centre is not the screen centre:
  // shift so the diagram's on-screen bounds sit in the middle of the free area.
  const right = new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 0).normalize()
  const up = new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 1).normalize()
  const offRight = (((minX + maxX) / 2) * size.width) / 2 + (INSET.right - INSET.left) / 2 / zoom
  // With labels, the parts sit below the middle by half the labels' room, so parts and labels together are centred.
  const offUp = (((minY + maxY) / 2) * size.height) / 2 + (INSET.top - INSET.bottom) / 2 / zoom + room / 2 / zoom
  const shift = right.multiplyScalar(offRight).add(up.multiplyScalar(offUp))
  return { position: probe.position.clone().add(shift), target: center.add(shift), zoom }
}

/**
 * Keeps the isometric camera framed on the given parts. When the set of
 * parts changes (a walkthrough step brings in new ones) it glides to the new
 * framing instead of jumping; afterwards the learner is free to pan and zoom.
 */
export function FitCamera({
  nodes,
  all = nodes,
  auto = true,
  top: wideTop = 70,
  narrowTop = wideTop,
  bottom: ownBottom = 110,
  left: ownLeft = 0,
  right: ownRight = 0,
}: {
  /** What to frame: in a walkthrough, the parts the current step is about. */
  nodes: SceneNode[]
  /** Everything on stage, for "fit everything". */
  all?: SceneNode[]
  /** Height, in pixels, of what floats along the top of the stage (tabs, view controls, live metrics). */
  top?: number
  /** The same on a phone-width stage, where the view controls drop onto a row of their own. */
  narrowTop?: number
  /** Height, in pixels, of what floats over the bottom of the stage (caption and controls): the system is framed above it. */
  bottom?: number
  /** Width, in pixels, of what floats down the left and the right of the stage (the design canvas's panels). */
  left?: number
  right?: number
  /** Follow `nodes` as they change. When false the camera only moves when asked to through `cameraBridge`. */
  auto?: boolean
}) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  // The layout's stage region, if one is registered, narrows the free area: each edge keeps the larger inset.
  // In the new frame (a region is registered) nothing floats over the stage, so the region alone sets the insets;
  // without one, the stage's own insets for what floats over it count, as before.
  const region = useRegionInsets()
  const own = region === NO_INSETS
  const top = own ? (size.width <= 640 ? narrowTop : wideTop) : region.top
  const bottom = own ? ownBottom : region.bottom
  const left = own ? ownLeft : region.left
  const right = own ? ownRight : region.right
  // The new frame on a desktop draws part labels over the parts; a phone draws balloons instead.
  const labelled = !own && size.width > 640
  // A change of screen (another step, a narrated or a live kind) is a cut: the next framing is instant.
  const screen = useStage((_, q) => q.screen())
  const lastScreen = useRef(screen)
  // A window being resized is framed again once it has been still for RESIZE_QUIET.
  const lastSize = useRef({ width: size.width, height: size.height })
  const quiet = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null
  // A move in progress: where the camera started, where it is going, and how far along it is.
  const move = useRef<{ from: Goal; to: Goal; t: number; seconds: number } | null>(null)
  const first = useRef(true)
  const key = nodes.map((n) => n.id).join(',')

  const glideTo = (to: Goal, seconds: number) => {
    if (!(camera instanceof THREE.OrthographicCamera)) return
    const from: Goal = {
      position: camera.position.clone(),
      target: controls?.target.clone() ?? to.target.clone(),
      zoom: camera.zoom,
    }
    move.current = { from, to, t: 0, seconds: first.current || reducedMotion() ? 0 : seconds }
  }

  useEffect(() => {
    if (!nodes.length || size.width === 0) return
    const cut = lastScreen.current !== screen
    lastScreen.current = screen
    const resized = lastSize.current.width !== size.width || lastSize.current.height !== size.height
    lastSize.current = { width: size.width, height: size.height }
    clearTimeout(quiet.current)
    // The very first framing always happens; after that, only while the camera is following the story.
    if (!(auto || first.current || cut)) return
    if (resized && !first.current && !cut) {
      quiet.current = setTimeout(() => glideTo(frame(nodes, size, top, bottom, left, right, labelled), 0), RESIZE_QUIET)
      return
    }
    glideTo(frame(nodes, size, top, bottom, left, right, labelled), cut ? 0 : GLIDE)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, size.width, size.height, auto, top, bottom, left, right, screen])
  useEffect(() => () => clearTimeout(quiet.current), [])

  useEffect(() => {
    cameraBridge.stop = () => {
      // The very first framing must finish, or the stage would be left wherever the camera started.
      if (!first.current) move.current = null
    }
    cameraBridge.fit = () => {
      if (nodes.length && size.width) glideTo(frame(nodes, size, top, bottom, left, right, labelled), GLIDE * 0.7)
    }
    cameraBridge.fitAll = () => {
      if (all.length && size.width) glideTo(frame(all, size, top, bottom, left, right, labelled), GLIDE * 0.7)
    }
    cameraBridge.focusOn = (picked) => {
      if (picked.length && size.width) glideTo(frame(picked, size, top, bottom, left, right, labelled), GLIDE * 0.7)
    }
    cameraBridge.zoomBy = (factor) => {
      if (!(camera instanceof THREE.OrthographicCamera)) return
      const to = move.current?.to
      glideTo(
        {
          position: to?.position ?? camera.position.clone(),
          target: to?.target ?? controls?.target.clone() ?? new THREE.Vector3(),
          zoom: Math.max(10, Math.min(220, (to?.zoom ?? camera.zoom) * factor)),
        },
        0.25,
      )
    }
  })

  useFrame((_, dt) => {
    const m = move.current
    if (!m || !(camera instanceof THREE.OrthographicCamera)) return
    m.t = m.seconds > 0 ? Math.min(1, m.t + Math.min(dt, 0.05) / m.seconds) : 1
    // Ease in and out: the camera starts gently, travels, and settles, instead of lurching off and creeping in.
    const k = m.t < 0.5 ? 4 * m.t ** 3 : 1 - (-2 * m.t + 2) ** 3 / 2
    camera.position.lerpVectors(m.from.position, m.to.position, k)
    // Zoom is a ratio, so it is blended as one: equal steps look equal to the eye.
    camera.zoom = m.from.zoom * (m.to.zoom / m.from.zoom) ** k
    camera.updateProjectionMatrix()
    if (controls) {
      controls.target.lerpVectors(m.from.target, m.to.target, k)
      controls.update()
    } else {
      camera.lookAt(m.to.target)
    }
    if (m.t >= 1) {
      // Arrived: let go, so the learner can pan and zoom freely.
      first.current = false
      move.current = null
    }
  })
  return null
}
