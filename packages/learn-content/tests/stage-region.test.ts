import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { frame } from '@runeazy/learn-engine/FitCamera'
import { MODEL_HEIGHT } from '@runeazy/learn-engine/models'
import { lessons } from '@runeazy/learn-content/lessons'
import { NO_INSETS, canvasBox, followBox, regionInsets, registerStageRegion, showsRegions, stageRegion, subscribeStageRegion, withRegion } from '@runeazy/learn-engine/lib/stageRegion'

/**
 * F7: the layout can tell the 3D stage which rectangle of the window is free for it, and the camera frames the
 * system inside that rectangle. While no region is registered nothing changes.
 */
describe('stage region sums', () => {
  const canvas = { left: 0, top: 0, width: 1440, height: 900 }

  it('covers nothing while there is no region', () => {
    expect(regionInsets(canvas, null)).toEqual(NO_INSETS)
  })

  it('gives each edge of the canvas outside the region as an inset', () => {
    expect(regionInsets(canvas, { left: 400, top: 100, width: 700, height: 600 })).toEqual({ top: 100, right: 340, bottom: 200, left: 400 })
  })

  it('works for a canvas that is not at the corner of the window', () => {
    expect(regionInsets({ left: 100, top: 50, width: 800, height: 600 }, { left: 300, top: 50, width: 600, height: 300 })).toEqual({ top: 0, right: 0, bottom: 300, left: 200 })
  })

  it('ignores a region larger than the canvas, or one that leaves it no room', () => {
    expect(regionInsets(canvas, { left: -10, top: -10, width: 2000, height: 2000 })).toEqual(NO_INSETS)
    expect(regionInsets(canvas, { left: 1500, top: 0, width: 200, height: 900 })).toEqual(NO_INSETS)
  })

  it('keeps the larger inset on each edge, so the system never goes under an overlay', () => {
    expect(withRegion({ top: 70, right: 0, bottom: 150, left: 0 }, { top: 20, right: 400, bottom: 0, left: 10 })).toEqual({ top: 70, right: 400, bottom: 150, left: 10 })
    expect(withRegion({ top: 70, right: 0, bottom: 150, left: 0 }, NO_INSETS)).toEqual({ top: 70, right: 0, bottom: 150, left: 0 })
  })

  it('places a canvas scaled about its centre by its own size', () => {
    // The entrance animation draws the stage at 72% for a moment; the canvas itself is still full size.
    expect(canvasBox({ left: 201.6, top: 126, width: 1036.8, height: 648 }, 1440, 900)).toEqual({ left: 0, top: 0, width: 1440, height: 900 })
  })

  it('outlines the region only with ?regions=1', () => {
    expect(showsRegions('?regions=1')).toBe(true)
    expect(showsRegions('?look=graphite&regions=1')).toBe(true)
    expect(showsRegions('')).toBe(false)
    expect(showsRegions('?regions=0')).toBe(false)
  })
})

describe('stage region registry', () => {
  it('counts the newest region, and the one before it again when the newest goes', () => {
    let calls = 0
    const stop = subscribeStageRegion(() => calls++)
    expect(stageRegion()).toBeNull()
    const a = registerStageRegion()
    a.set({ left: 0, top: 0, width: 500, height: 400 })
    const first = stageRegion()
    expect(first).toEqual({ left: 0, top: 0, width: 500, height: 400 })
    // The same rectangle again is not a change.
    a.set({ left: 0, top: 0, width: 500, height: 400 })
    expect(stageRegion()).toBe(first)
    const b = registerStageRegion()
    b.set({ left: 10, top: 20, width: 300, height: 200 })
    expect(stageRegion()).toEqual({ left: 10, top: 20, width: 300, height: 200 })
    b.remove()
    expect(stageRegion()).toEqual({ left: 0, top: 0, width: 500, height: 400 })
    // A region with no size does not count.
    a.set({ left: 0, top: 0, width: 0, height: 0 })
    expect(stageRegion()).toBeNull()
    a.remove()
    expect(stageRegion()).toBeNull()
    stop()
    expect(calls).toBe(4)
  })
})

describe('the camera frames every system inside the free area', () => {
  // Where a part and the room for its label land on screen with the camera the fit chose.
  const onScreen = (goal: ReturnType<typeof frame>, size: { width: number; height: number }, pos: [number, number, number], up: number) => {
    const cam = new THREE.OrthographicCamera(-size.width / 2, size.width / 2, size.height / 2, -size.height / 2, 0.1, 200)
    cam.position.copy(goal.position)
    cam.lookAt(goal.target)
    cam.zoom = goal.zoom
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
    const v = new THREE.Vector3(pos[0], pos[1] + up, pos[2]).project(cam)
    return { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height }
  }
  const scenes = lessons.filter((l) => l.scene?.nodes?.length).slice(0, 12)
  const cases = [
    { name: '1440 x 900, a region in the middle left', size: { width: 1440, height: 900 }, region: { left: 80, top: 140, width: 760, height: 620 } },
    { name: '1280 x 720, a region on the right', size: { width: 1280, height: 720 }, region: { left: 520, top: 90, width: 700, height: 560 } },
  ]
  for (const c of cases)
    it(c.name, () => {
      const ins = regionInsets({ left: 0, top: 0, ...c.size }, c.region)
      let checked = 0
      for (const l of scenes) {
        const nodes = l.scene.nodes
        const goal = frame(nodes, c.size, ins.top, ins.bottom, ins.left, ins.right)
        // At its limits the zoom no longer follows the free area (a tiny or a huge system): not this test's case.
        if (goal.zoom <= 10 || goal.zoom >= 70) continue
        checked++
        for (const n of nodes)
          for (const up of [0, MODEL_HEIGHT[n.type]]) {
            const p = onScreen(goal, c.size, n.pos, up)
            expect(p.x, `${l.meta.id}/${n.id} x`).toBeGreaterThanOrEqual(c.region.left)
            expect(p.x, `${l.meta.id}/${n.id} x`).toBeLessThanOrEqual(c.region.left + c.region.width)
            expect(p.y, `${l.meta.id}/${n.id} y`).toBeGreaterThanOrEqual(c.region.top)
            expect(p.y, `${l.meta.id}/${n.id} y`).toBeLessThanOrEqual(c.region.top + c.region.height)
          }
      }
      expect(checked).toBeGreaterThan(6)
    })
})

describe('following where an element is', () => {
  /** A stand-in for the browser's animation frames: run one frame at a time. */
  function frames() {
    let queued: (() => void) | null = null
    return {
      frame: (cb: () => void) => ((queued = cb), 1),
      cancel: () => void (queued = null),
      next: () => {
        const cb = queued
        queued = null
        cb?.()
      },
      get waiting() {
        return queued !== null
      },
    }
  }

  it('notices a move that keeps the size (a column shifted by a drawer, a transition), once per change', () => {
    const f = frames()
    let box = { left: 0, top: 0, width: 600, height: 400 }
    const seen: number[] = []
    const stop = followBox(() => box, (b) => seen.push(b.left), f.frame, f.cancel)
    expect(seen).toEqual([0])
    f.next()
    f.next()
    expect(seen).toEqual([0])
    box = { ...box, left: 280 }
    f.next()
    f.next()
    expect(seen).toEqual([0, 280])
    stop()
    expect(f.waiting).toBe(false)
    box = { ...box, left: 0 }
    f.next()
    expect(seen).toEqual([0, 280])
  })
})
