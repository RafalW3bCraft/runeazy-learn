import type { Params, SceneConfig, SceneNode, SimConfig } from './types'

/** Default value of every control declared in scene.json. */
export function controlDefaults(sim: SimConfig | undefined): Params {
  return Object.fromEntries((sim?.controls ?? []).map((c) => [c.key, c.default]))
}

/** Is this part present for the current control values? (see SceneNode.when) */
export function isPresent(node: SceneNode, params: Params): boolean {
  if (node.walkOnly) return false
  const w = node.when
  if (!w) return true
  const v = params[w.param]
  if (w.gte !== undefined && !(typeof v === 'number' && v >= w.gte)) return false
  if (w.eq !== undefined && v !== w.eq) return false
  return true
}

/** The scene with absent parts, and the cables attached to them, removed. */
export function presentScene(scene: SceneConfig, params: Params): Pick<SceneConfig, 'nodes' | 'edges'> {
  const nodes = scene.nodes.filter((n) => isPresent(n, params))
  const ids = new Set(nodes.map((n) => n.id))
  return { nodes, edges: scene.edges.filter(([a, b, options]) => !options?.walkOnly && ids.has(a) && ids.has(b)) }
}

/** Clients that are programs, not people: they stay one laptop however busy it gets. */
const PROGRAMS = new Set(['curl', 'pythonbot'])

/**
 * How many people stand for a client part in the live system. One laptop cannot be the source of a rush of
 * requests, so once the learner raises the traffic control above where it starts, the laptop becomes a small
 * group of people (3), and from halfway to the top of the slider a crowd (5). 0 means: draw the laptop.
 * The traffic control is the slider with the key `rps`.
 */
export function crowdSize(sim: SimConfig | undefined, params: Params, node: SceneNode): 0 | 3 | 5 {
  if (node.type !== 'client' || (node.tech && PROGRAMS.has(node.tech))) return 0
  const control = sim?.controls?.find((c) => c.key === 'rps')
  if (!control || control.type !== 'slider' || control.max <= control.default) return 0
  const value = params[control.key]
  if (typeof value !== 'number' || value <= control.default) return 0
  return (value - control.default) / (control.max - control.default) >= 0.5 ? 5 : 3
}
