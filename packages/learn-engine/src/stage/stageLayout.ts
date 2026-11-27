import { create } from 'zustand'
import type { Pt, Rect, Seg } from '../lib/placement'

/**
 * What the stage engine knows about the drawing on screen now, shared between the parts of the engine that place
 * things on it: the part labels' projector (engine/Labels.tsx) writes it when the camera comes to rest, and the
 * narration card (engine/WalkPackets.tsx) reads it to keep off the parts, labels, notes, wires and leaders.
 * Plain mutable data in pixels of the stage, not React state: it changes with the camera.
 */
export interface StageLayout {
  /** The camera rectangle, in pixels of the stage (labels, notes and the card stay inside it). */
  area: Rect | null
  /** Each part's box on screen, by id. */
  parts: Map<string, Rect>
  /** The boxes of the labels, notes and the part list. */
  boxes: Rect[]
  /** The wires between parts, as drawn on the floor. */
  wires: Seg[]
  /** The notes' leaders. */
  leaders: Seg[]
  /** Counts up each time the camera comes to rest and the layout is placed again. */
  version: number
  /** The parts wear numbered balloons (the crowded fallback), not labels. */
  balloons: boolean
}

export const stageLayout: StageLayout = { area: null, parts: new Map(), boxes: [], wires: [], leaders: [], version: 0, balloons: false }

/** One part of the crowded fallback's list: its balloon number, name, logo and live numbers. */
export interface ListedPart {
  id: string
  n: number
  name: string
  tech?: string
  dim?: boolean
  talk?: boolean
}

/**
 * The parts on stage in the order of their balloons (top of the stage first), for the part list under the drawing.
 * The phone's Parts slot reads it through <PartList> (ui/stage/PartList.tsx).
 */
export const useStageParts = create<{ parts: ListedPart[]; balloons: boolean }>(() => ({ parts: [], balloons: false }))

/** The point of a projected world position, in pixels of a canvas of `size`. */
export const toScreen = (v: { x: number; y: number }, size: { width: number; height: number }): Pt => ({
  x: ((v.x + 1) / 2) * size.width,
  y: ((1 - v.y) / 2) * size.height,
})

// In development, the layout can be read from the browser console (and by the shot tool's checks): __stage.
if (import.meta.env.DEV) Object.assign(globalThis, { __stage: stageLayout })
