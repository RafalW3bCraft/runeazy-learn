import { useEffect, useState } from 'react'
import { followBox, type Box } from '../lib/stageRegion'

/** The frame's elements a screen may want to measure: the stage, the camera rectangle and the key line. */
export type FrameEl = 'stage' | 'camera' | 'key'

const els: Partial<Record<FrameEl, HTMLElement | null>> = {}
const listeners = new Set<() => void>()

/** The frame says where its stage, camera rectangle and key line are (StagePane does this). */
export function registerFrameEl(name: FrameEl, el: HTMLElement | null) {
  if (els[name] === el) return
  els[name] = el
  listeners.forEach((l) => l())
}

export interface FrameRects {
  stage: Box | null
  camera: Box | null
  key: Box | null
}

const read = (el: HTMLElement | null | undefined): Box | null => {
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/**
 * The boxes of the stage, the camera rectangle and the key line, in CSS pixels of the window, followed as they move
 * (a resize, a change of screen kind). For placing what a screen draws on the stage outside the camera rectangle.
 */
export function useFrameRects(): FrameRects {
  const [rects, setRects] = useState<FrameRects>({ stage: null, camera: null, key: null })
  const [, setEpoch] = useState(0)
  useEffect(() => {
    const changed = () => setEpoch((n) => n + 1)
    listeners.add(changed)
    return () => void listeners.delete(changed)
  }, [])
  const stage = els.stage
  const camera = els.camera
  const key = els.key
  useEffect(() => {
    const stops = (['stage', 'camera', 'key'] as const).map((name) => {
      const el = els[name]
      if (!el) return () => {}
      return followBox(
        () => read(el)!,
        (box) => setRects((r) => ({ ...r, [name]: box })),
      )
    })
    return () => stops.forEach((stop) => stop())
  }, [stage, camera, key])
  return rects
}
