/**
 * The stage region: the rectangle of the window that the layout leaves free for the 3D stage.
 *
 * A layout registers an element as the region (see `useStageRegion` in ui/useStageRegion.ts). Every 3D stage
 * (the topic stage, the Inside board, the home map, the design canvas) then frames its system inside that
 * rectangle: the part of its canvas outside the region counts as covered, through the insets the camera
 * already has. While no region is registered every stage is framed exactly as before.
 *
 * Plain module, no React: the pure sums are tested in Node.
 */

/** A rectangle in CSS pixels of the window (as getBoundingClientRect gives it). */
export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** How much of each edge of a canvas is covered, in CSS pixels of the canvas. */
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

/**
 * How much of each edge of the canvas lies outside the region. Nothing is covered when there is no region.
 * A region larger than the canvas covers nothing; a region that misses the canvas altogether is ignored,
 * since there would be nowhere to draw.
 */
export function regionInsets(canvas: Box, region: Box | null): Insets {
  if (!region || canvas.width <= 0 || canvas.height <= 0) return NO_INSETS
  const left = Math.max(0, region.left - canvas.left)
  const top = Math.max(0, region.top - canvas.top)
  const right = Math.max(0, canvas.left + canvas.width - (region.left + region.width))
  const bottom = Math.max(0, canvas.top + canvas.height - (region.top + region.height))
  if (left + right >= canvas.width || top + bottom >= canvas.height) return NO_INSETS
  return { top: Math.round(top), right: Math.round(right), bottom: Math.round(bottom), left: Math.round(left) }
}

/**
 * A stage's own insets (what floats over its canvas today) combined with the region's: each edge keeps the
 * larger of the two, so a region only ever narrows the free area and never puts the system under an overlay.
 */
export function withRegion(own: Insets, region: Insets): Insets {
  return {
    top: Math.max(own.top, region.top),
    right: Math.max(own.right, region.right),
    bottom: Math.max(own.bottom, region.bottom),
    left: Math.max(own.left, region.left),
  }
}

/**
 * Where a canvas is in the window. The entrance and dive animations scale the stage about its centre, so the
 * centre is taken from the drawn rectangle and the size from the canvas's own (unscaled) size.
 */
export function canvasBox(drawn: Box, width: number, height: number): Box {
  const cx = drawn.left + drawn.width / 2
  const cy = drawn.top + drawn.height / 2
  return { left: cx - width / 2, top: cy - height / 2, width, height }
}

/**
 * Follows where something is in the window: `read` is looked at once every animation frame, and `changed` is told
 * the box at once and again each time it differs. So a move is seen whatever caused it (a resize, a scroll, a
 * column shifted by a drawer opening beside it, a transition), which no resize or scroll event alone reports.
 * Returns the way to stop. (The frame functions are the browser's; the tests pass their own.)
 */
export function followBox(
  read: () => Box,
  changed: (box: Box) => void,
  frame: (cb: () => void) => number = requestAnimationFrame,
  cancel: (id: number) => void = cancelAnimationFrame,
): () => void {
  let last: Box | null = null
  let id = 0
  const look = () => {
    const r = read()
    const box = { left: r.left, top: r.top, width: r.width, height: r.height }
    if (!same(box, last)) {
      last = box
      changed(box)
    }
    id = frame(look)
  }
  look()
  return () => cancel(id)
}

// The registered regions, newest last. Only the newest one counts; when it goes the one before it counts again.
let entries: { id: number; box: Box | null }[] = []
let nextId = 1
let current: Box | null = null
const listeners = new Set<() => void>()

function same(a: Box | null, b: Box | null) {
  if (a === b) return true
  if (!a || !b) return false
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height
}

function publish() {
  const box = entries.length ? entries[entries.length - 1].box : null
  if (same(box, current)) return
  current = box
  listeners.forEach((l) => l())
}

/** Registers a region and returns its handle: `set` moves it (null while it has no size), `remove` lets it go. */
export function registerStageRegion(): { set: (box: Box | null) => void; remove: () => void } {
  const id = nextId++
  entries.push({ id, box: null })
  return {
    set: (box) => {
      const entry = entries.find((e) => e.id === id)
      if (!entry) return
      entry.box = box && box.width > 0 && box.height > 0 ? { left: box.left, top: box.top, width: box.width, height: box.height } : null
      publish()
    },
    remove: () => {
      entries = entries.filter((e) => e.id !== id)
      publish()
    },
  }
}

/** The region that counts now, or null. The same object until it changes (safe for useSyncExternalStore). */
export function stageRegion(): Box | null {
  return current
}

/** Calls `listener` whenever the region that counts changes; returns the unsubscribe. */
export function subscribeStageRegion(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** `?regions=1` in the address outlines the registered region, for the people building the layout. */
export function showsRegions(search: string): boolean {
  return new URLSearchParams(search).get('regions') === '1'
}
