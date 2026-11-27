import type { Params, SceneConfig } from '../types'

/** Packet speed in world units per second. */
export const SPEED = 4

/** Packet colours shared by every scenario, so a colour means the same thing everywhere. */
export const COLORS = {
  request: '#ffc53d', // ordinary request (yellow)
  hit: '#34d399', // served fast / success (green)
  miss: '#fb923c', // slow path / cache miss (orange)
  write: '#f472b6', // writes (pink)
  sync: '#60a5fa', // replication / background sync (blue)
  dns: '#a78bfa', // DNS lookups (purple)
  error: '#ef4444', // rejected / failed (red)
} as const

export type Tone = 'info' | 'ok' | 'warn' | 'err'

/** One packet's journey through the graph. */
export interface Trip {
  /** Node ids, in order. */
  hops: string[]
  color: string
  /** Travel back along the same hops after arriving (a response). */
  back?: boolean
  backColor?: string
  /** Packet is rejected on reaching this hop index: it flashes red and vanishes. */
  dropAt?: number
  /** Seconds to wait before the packet appears. */
  delay?: number
  /** Speed multiplier (1 = normal). */
  speed?: number
  /**
   * Text that rides on the packet, for requests the learner sent from the
   * terminal: `tag` on the way out ("GET /products/42"), `backTag` on the way
   * back ("200 OK · HIT"), `dropTag` when rejected ("503").
   */
  tag?: string
  backTag?: string
  dropTag?: string
  /** Colour of the tag. Default: neutral on the way out, green on the way back, red when dropped. */
  tagTone?: Tone
  /**
   * This trip is an answer on its way back, sent as a trip of its own and not as a return leg. It is not
   * counted as work arriving at the parts it passes (see the per-part numbers in engine.ts).
   */
  reply?: boolean
  /** Free-form data the scenario attaches and reads back in onArrive / onReturn. */
  meta?: Record<string, unknown>
}

export interface Stat {
  /**
   * The part this number belongs to. It is then shown on that part on the stage, not in the row of
   * whole-system numbers along the top. A part with no number of its own gets one from the engine:
   * what reaches it each second.
   */
  node?: string
  label: string
  /** Formatted for display, e.g. "87%" or "4.2". */
  value: string
  tone?: 'good' | 'bad' | 'neutral'
  /** A scenario failure to show in the live status line alongside any manually failed nodes. */
  failure?: string
  /** The same reading as a plain number. Give it and the stat gets a sparkline chart. */
  num?: number
}

/** A line in a part's log, written the way that product really logs. */
export interface LogLine {
  /** Node id the line belongs to. */
  node: string
  text: string
  tone: Tone
  /** Simulation time in seconds. */
  t: number
}

/** A line in the learner's terminal. `cmd` is the command they ran. */
export interface TermLine {
  text: string
  tone: Tone | 'cmd'
}

/** A config file as the real product would have it, reflecting the current controls. */
export interface ConfigFile {
  /** Node id the file belongs to. */
  node: string
  /** e.g. "/etc/nginx/conf.d/shop.conf" */
  path: string
  text: string
}

export interface SimContext<P = unknown> {
  scene: SceneConfig
  /** Current control values. */
  params: Params
  /** Ids of parts the learner has taken down. */
  failed: ReadonlySet<string>
  /** Seconds since the simulation started (only advances while playing). */
  time: number
  /** Traffic multiplier: 1 normally, higher during a Spike. Multiply your request rate by it. */
  traffic: number
  /** The learner's deployed code, adapted by the lab's `toPolicy`. Undefined: use the built-in behaviour. */
  policy?: P
  /** Requests a second the engine counted at this part lately: sent by it (a client) or reaching it (any other part). */
  flow(node: string): number
  /** Seeded random number in [0, 1). Use this, never Math.random(), so runs can be replayed in tests. */
  rand(): number
  emit(trip: Trip): void
  /** Append a line to a part's log (shown in the inspector), in that product's real log format. */
  log(node: string, text: string, tone?: Tone): void
  /** Print a line to the learner's terminal. */
  print(text: string, tone?: Tone): void
}

/**
 * A scenario is the behaviour behind one lesson: it decides which requests
 * to send where, reacts when they arrive, and reports live numbers.
 *
 * It runs inside the simulation worker (see engine.ts): no DOM, no React,
 * no Three.js, and everything it returns must be plain data.
 */
export interface Scenario<S = any, P = any> {
  init(scene: SceneConfig, params: Params): S
  tick(state: S, ctx: SimContext<P>, dt: number): void
  /** A trip reached its last hop (before any return leg), or the hop where it is dropped. */
  onArrive?(state: S, trip: Trip, ctx: SimContext<P>, dropped: boolean): void
  /** A trip with `back: true` got back to its first hop. */
  onReturn?(state: S, trip: Trip, ctx: SimContext<P>): void
  stats?(state: S, ctx: SimContext<P>): Stat[]
  /** Edges drawn as cut (e.g. a network partition). */
  cutEdges?(params: Params): [string, string][]
  /** Per-node fill level (e.g. queue backlog) that models can visualise. */
  loads?(state: S): Record<string, number>
  /** Live config files for the inspector. */
  config?(state: S, ctx: SimContext<P>): ConfigFile[]
  /** Run a terminal command declared in scene.json `sim.commands`. Print its output with ctx.print. */
  onCommand?(state: S, id: string, ctx: SimContext<P>): void
  /**
   * Goal checks for missions.json, keyed by mission id. Return true when the
   * goal is met right now (or a 0..1 number for partial progress). The engine
   * requires it to stay met for the mission's `hold` seconds.
   */
  checks?: Record<string, (state: S, ctx: SimContext<P>) => boolean | number>
}

/** Seconds a packet takes to travel along these hops (one way). */
export function travelTime(scene: SceneConfig, hops: string[], speed = 1) {
  const pos = new Map(scene.nodes.map((n) => [n.id, n.pos]))
  let d = 0
  for (let i = 0; i < hops.length - 1; i++) {
    const a = pos.get(hops[i])
    const b = pos.get(hops[i + 1])
    if (a && b) d += Math.hypot(b[0] - a[0], b[2] - a[2])
  }
  return d / (SPEED * speed)
}

/** Read a control value with a typed fallback. */
export function p(params: Params, key: string, fallback: number): number
export function p(params: Params, key: string, fallback: boolean): boolean
export function p(params: Params, key: string, fallback: string): string
export function p(params: Params, key: string, fallback: number | boolean | string) {
  return params[key] ?? fallback
}

/** Helper: fires `fn` `rate` times per second, carrying fractions between frames. */
export function every(acc: { t: number }, rate: number, dt: number, fn: () => void) {
  if (rate <= 0) return
  acc.t += dt
  const interval = 1 / rate
  let guard = 0
  while (acc.t >= interval && guard++ < 20) {
    acc.t -= interval
    fn()
  }
}

/** Helper: rolling per-second rate from event timestamps. */
export class RateMeter {
  private events: number[] = []
  mark(now: number) {
    this.events.push(now)
  }
  /** Events per second over the last `window` seconds. */
  rate(now: number, window = 3) {
    this.events = this.events.filter((t) => now - t <= window)
    return this.events.length / window
  }
  /** Number of events in the last `window` seconds. */
  count(now: number, window = 3) {
    return Math.round(this.rate(now, window) * window)
  }
}

export const pct = (n: number) => `${Math.round(n * 100)}%`
export const num = (n: number, digits = 1) => n.toFixed(digits).replace(/\.0$/, '')
/** Wall-clock style timestamp for log lines: sim second 3.2 → "12:00:03". */
export const clock = (t: number) => {
  const s = Math.floor(t) % 86400
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(12 + Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
}
