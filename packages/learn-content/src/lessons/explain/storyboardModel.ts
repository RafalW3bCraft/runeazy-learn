import type { Tone } from './spec'

export type Point = [number, number]
export type Surface = 'diagram' | 'phone' | 'world' | 'board'
export type PartShape = 'browser' | 'lookup' | 'cache' | 'database' | 'identity' | 'shield' | 'router' | 'user' | 'worker' | 'service' | 'queue' | 'pin' | 'chip' | 'memory' | 'drive' | 'port' | 'slot'

export interface StoryPart {
  id: string
  label: string
  detail: string
  at: Point
  small?: Point
  mapAt?: Point
  shape: PartShape
}

export interface StoryMove {
  from: string
  to: string
  label: string
  tone?: Tone
}

export interface StoryBeat {
  say: string
  title: string
  focus?: string[]
  states?: Record<string, { text: string; tone?: Tone }>
  moves?: StoryMove[]
  result?: { label: string; value: string }
}

/** Coordinates are on a 900 × 440 diagram. A part may have a separate position on the 400 × 388 phone canvas. */
export interface StoryboardSpec {
  idea: string
  kind: 'storyboard'
  title: string
  setup: {
    surface: Surface
    parts: StoryPart[]
    links?: [string, string][]
    comparison?: {
      action: string
      /** One-based step where the comparison is offered. */
      step: number
      beats: Record<string, Partial<Omit<StoryBeat, 'say'>>>
    }
  }
  steps: StoryBeat[]
}

export const SURFACES: Surface[] = ['diagram', 'phone', 'world', 'board']
export const SHAPES: PartShape[] = ['browser', 'lookup', 'cache', 'database', 'identity', 'shield', 'router', 'user', 'worker', 'service', 'queue', 'pin', 'chip', 'memory', 'drive', 'port', 'slot']

export function storyAt(spec: StoryboardSpec, step: number, compare = false): StoryBeat {
  const index = Math.max(0, Math.min(step, spec.steps.length - 1))
  const alternate = compare ? spec.setup.comparison?.beats[index + 1] : undefined
  return { ...spec.steps[index], ...alternate }
}

/** Orthographic projection of a board around its centre. Positive elevation lifts a component off the board. */
export function boardPoint([x, y]: Point, turn: number, elevation = 0): Point {
  const angle = turn * Math.PI / 180
  const dx = x - 450
  const dy = y - 220
  return [
    450 + dx * Math.cos(angle) - dy * Math.sin(angle),
    220 + (dx * Math.sin(angle) + dy * Math.cos(angle)) * 0.64 - elevation,
  ]
}

export function partPoint(part: StoryPart, surface: Surface, compact: boolean, turn: number): Point {
  if (compact) return part.small ?? [part.at[0] * 400 / 900, part.at[1]]
  return surface === 'board' ? boardPoint(part.at, turn) : part.at
}

/** Route endpoints stop outside the symbols so the moving token and arrowhead remain visible. */
export function connection([x1, y1]: Point, [x2, y2]: Point, fromRadius: number, toRadius: number, bend = 0) {
  const length = Math.hypot(x2 - x1, y2 - y1)
  if (!length) return ''
  const dx = (x2 - x1) / length
  const dy = (y2 - y1) / length
  const start = Math.min(fromRadius, length / 3)
  const end = Math.min(toRadius, length / 3)
  return `M ${x1 + dx * start} ${y1 + dy * start} Q ${(x1 + x2) / 2 - dy * bend} ${(y1 + y2) / 2 + dx * bend} ${x2 - dx * end} ${y2 - dy * end}`
}
