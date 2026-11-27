import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { cameraBridge } from './FitCamera'

/**
 * Set while something on the stage is being dragged about (a part on the design canvas): a press that would
 * otherwise take hold of the view leaves it where it is.
 */
export const gestureHold = { held: false }

const MIN_ZOOM = 10
const MAX_ZOOM = 220

/** Safari's own pinch events (it does not report a pinch as a wheel event). */
interface GestureEvent extends UIEvent {
  scale: number
  clientX: number
  clientY: number
}

/**
 * How the stage answers a touchpad and a mouse wheel, the way maps and design tools do:
 *
 * - pinch (or Ctrl / Cmd + scroll)  zooms, towards the pointer
 * - two-finger scroll               moves the view
 * - a mouse wheel                   zooms, towards the pointer
 *
 * - drag with the mouse             moves the view, the floor staying under the pointer
 *
 * Touch-screen gestures are left to the camera controls.
 * `onUse` is called whenever the learner moves the view this way.
 */
export function StageGestures({ onUse }: { onUse?: () => void }) {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null

  useEffect(() => {
    // The whole stage, labels included: listening here in the capture phase means the gesture works
    // wherever the pointer is, and reaches us before the camera controls' own wheel handling.
    const stage = gl.domElement.closest('.scene') ?? gl.domElement
    if (!(camera instanceof THREE.OrthographicCamera)) return
    const v = new THREE.Vector3()
    const before = new THREE.Vector3()
    const right = new THREE.Vector3()
    const up = new THREE.Vector3()

    const used = () => {
      cameraBridge.stop()
      onUse?.()
    }
    const shift = (delta: THREE.Vector3) => {
      camera.position.add(delta)
      controls?.target.add(delta)
      controls?.update()
    }

    /** Zoom by `factor`, keeping the point under the pointer where it is. */
    const zoomAt = (clientX: number, clientY: number, factor: number) => {
      const rect = gl.domElement.getBoundingClientRect()
      const x = ((clientX - rect.left) / rect.width) * 2 - 1
      const y = -((clientY - rect.top) / rect.height) * 2 + 1
      before.set(x, y, 0).unproject(camera)
      camera.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, camera.zoom * factor))
      camera.updateProjectionMatrix()
      v.set(x, y, 0).unproject(camera)
      shift(before.sub(v))
    }

    /** Move the view by a number of screen pixels, sliding along the floor. */
    const panBy = (dx: number, dy: number) => {
      right.setFromMatrixColumn(camera.matrixWorld, 0).normalize()
      up.setFromMatrixColumn(camera.matrixWorld, 1)
      // "Up the screen" is "away along the floor": flatten it, and stretch it to make up for the tilt.
      up.y = 0
      const tilt = up.length() || 1
      up.normalize()
      shift(right.multiplyScalar(dx / camera.zoom).add(up.multiplyScalar(-dy / camera.zoom / tilt)))
    }

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      used()
      // Lines or pages instead of pixels (Firefox with a mouse): bring them to pixels.
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      const dx = e.deltaX * unit
      const dy = e.deltaY * unit
      // A pinch arrives as a wheel event with Ctrl held; Cmd + scroll is treated the same.
      if (e.ctrlKey || e.metaKey) return zoomAt(e.clientX, e.clientY, Math.exp(-dy * 0.012))
      // Telling a touchpad from a mouse wheel: a touchpad reports exact pixels, for which browsers set the old
      // `wheelDeltaY` to exactly -3 times `deltaY`; a mouse wheel reports notches, where that does not hold.
      // Without `wheelDeltaY`, pixels mean a touchpad and lines mean a mouse.
      const notch = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY
      const touchpad = notch ? notch === -3 * e.deltaY : e.deltaMode === 0
      if (!touchpad) return zoomAt(e.clientX, e.clientY, Math.exp(-Math.sign(dy) * Math.min(Math.abs(dy), 120) * 0.0022))
      panBy(dx, dy)
    }

    let pinch = 1
    const onGestureStart = (e: Event) => {
      e.preventDefault()
      pinch = 1
    }
    const onGestureChange = (e: Event) => {
      e.preventDefault()
      const g = e as GestureEvent
      used()
      zoomAt(g.clientX, g.clientY, g.scale / pinch)
      pinch = g.scale
    }

    // Dragging with the mouse. The camera controls would slide the floor by the same distance in every
    // direction, which on a tilted floor moves it only half as far as the pointer up and down the screen.
    // Here the floor follows the pointer exactly. A press that does not move stays an ordinary click.
    let drag: { x: number; y: number; moved: boolean } | null = null
    const onDown = (e: Event) => {
      const p = e as PointerEvent
      if (p.pointerType !== 'mouse' || p.button !== 0 || p.target !== gl.domElement || gestureHold.held) return
      drag = { x: p.clientX, y: p.clientY, moved: false }
    }
    const onMove = (e: PointerEvent) => {
      if (!drag) return
      const dx = e.clientX - drag.x
      const dy = e.clientY - drag.y
      if (!drag.moved && Math.hypot(dx, dy) < 4) return
      if (!drag.moved) {
        drag.moved = true
        stage.classList.add('is-dragging')
        used()
      }
      drag.x = e.clientX
      drag.y = e.clientY
      panBy(-dx, -dy)
    }
    const onUp = () => {
      drag = null
      stage.classList.remove('is-dragging')
    }
    stage.addEventListener('pointerdown', onDown)
    addEventListener('pointermove', onMove)
    addEventListener('pointerup', onUp)
    addEventListener('pointercancel', onUp)

    stage.addEventListener('wheel', onWheel as EventListener, { capture: true, passive: false })
    stage.addEventListener('gesturestart', onGestureStart, { passive: false })
    stage.addEventListener('gesturechange', onGestureChange, { passive: false })
    return () => {
      stage.removeEventListener('pointerdown', onDown)
      removeEventListener('pointermove', onMove)
      removeEventListener('pointerup', onUp)
      removeEventListener('pointercancel', onUp)
      stage.classList.remove('is-dragging')
      stage.removeEventListener('wheel', onWheel as EventListener, { capture: true })
      stage.removeEventListener('gesturestart', onGestureStart)
      stage.removeEventListener('gesturechange', onGestureChange)
    }
  }, [gl, camera, controls, onUse])

  return null
}
