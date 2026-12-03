import type { Params, SceneConfig, Vec3 } from '../types'
import { controlDefaults, isPresent } from '../sceneData'
import { describe } from '../lab/evaluate'
import { getScenario } from './registry'
import { COLORS, RateMeter, SPEED, num } from './types'
import type { ConfigFile, LogLine, Scenario, SimContext, Stat, TermLine, Tone, Trip } from './types'

const MAX_PACKETS = 400
const MAX_TAGS = 8
const MAX_PENDING_LINES = 300
/** Height packets travel at, above the cables. */
const PACKET_Y = 0.16
/** Seconds a rejected packet flashes before it disappears. */
const DROP_TIME = 0.6
/** Longest slice of time simulated in one go; longer steps are split up. */
const MAX_SUBSTEP = 0.05
const SPIKE_FACTOR = 5
const SPIKE_SECONDS = 3

/** What the page tells the engine on every step. */
export interface EngineInput {
  params: Params
  /** Ids of parts the learner has taken down. */
  failed: string[]
  /** The mission being played, if any. Only its check is evaluated. */
  mission?: { id: string; hold: number } | null
  /**
   * Draw packets without motion (the reader asked for reduced motion): each packet is shown at the part it is
   * heading for instead of sliding along the link. Timing, stats and logs are unchanged.
   */
  still?: boolean
}

/** Everything needed to draw the packets for one frame. Plain typed arrays, cheap to post from a worker. */
export interface Frame {
  count: number
  /** x, y, z per packet. */
  positions: Float32Array
  /** r, g, b per packet, in linear colour space (what Three.js instance colours expect). */
  colors: Float32Array
  scales: Float32Array
  /** Text riding on traced packets. */
  tags: PacketTag[]
}

export interface PacketTag {
  x: number
  y: number
  z: number
  text: string
  tone: Tone
}

export interface MissionStatus {
  id: string
  /** 0..1: how close the goal is right now. */
  progress: number
  /** Seconds the goal has been continuously met. */
  held: number
  hold: number
  done: boolean
}

/** Slower-changing state for the UI, sent a few times per second. */
export interface UiUpdate {
  time: number
  stats: Stat[]
  loads: Record<string, number>
  cut: [string, string][]
  /** Lines added since the previous update. */
  logs: LogLine[]
  terminal: TermLine[]
  /** Null when unchanged since the previous update. */
  config: ConfigFile[] | null
  mission: MissionStatus | null
  /** True while the learner's code is running the system. */
  policyActive: boolean
  /** Why the learner's code was stopped, if it was. */
  policyError: string | null
}

interface Packet {
  trip: Trip
  path: Vec3[]
  seg: number
  t: number
  delay: number
  returning: boolean
  /** > 0 while the rejected-packet flash plays. */
  dying: number
  dead: boolean
  rgb: readonly [number, number, number]
}

/** Small, fast, seedable random number generator (mulberry32). */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const linearCache = new Map<string, readonly [number, number, number]>()
/** "#ffc53d" → linear-space r, g, b in 0..1. */
function hexToLinear(hex: string) {
  let rgb = linearCache.get(hex)
  if (!rgb) {
    const n = parseInt(hex.replace('#', ''), 16)
    const lin = (c: number) => {
      const s = c / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    rgb = [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)]
    linearCache.set(hex, rgb)
  }
  return rgb
}

const RED = hexToLinear(COLORS.error)
const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n)

/**
 * The simulation, with no DOM, React or Three.js: scenario state, packets,
 * logs, terminal output, mission checks and the learner's deployed code.
 *
 * In the app it lives in a Web Worker (sim.worker.ts) so learner code can
 * never freeze the page. Tests construct it directly; with the same seed and
 * the same inputs it always produces the same run.
 */
export class SimEngine {
  time = 0
  /** Why the learner's code was stopped, if it was. Cleared by the next setPolicy(). */
  policyError: string | null = null

  private readonly scenario: Scenario
  private readonly positions: Map<string, Vec3>
  private state: unknown
  private packets: Packet[] = []
  private rand = mulberry32(1)
  private input: EngineInput
  private failed = new Set<string>()
  private spikeUntil = -1
  private policyFactory: (() => unknown) | null = null
  private policy: unknown
  private mission: MissionStatus | null = null
  private pendingLogs: LogLine[] = []
  private pendingTerm: TermLine[] = []
  private lastConfigKey = ''
  /** What each part did lately: requests it sent (clients) or that reached it (every other part). */
  private flow = new Map<string, RateMeter>()
  private readonly clients: Set<string>
  private readonly ctx: SimContext

  constructor(
    readonly scene: SceneConfig,
    private readonly seed = 1,
  ) {
    if (!scene.sim) throw new Error('This scene has no simulation.')
    this.scenario = getScenario(scene.sim.kind)
    this.positions = new Map(scene.nodes.map((n) => [n.id, n.pos]))
    this.clients = new Set(scene.nodes.filter((n) => n.type === 'client').map((n) => n.id))
    this.input = { params: controlDefaults(scene.sim), failed: [], mission: null }
    this.ctx = {
      scene,
      params: this.input.params,
      failed: this.failed,
      time: 0,
      traffic: 1,
      policy: undefined,
      flow: (node) => this.flow.get(node)?.rate(this.time) ?? 0,
      rand: () => this.rand(),
      emit: (trip) => this.emit(trip),
      log: (node, text, tone = 'info') => {
        if (this.pendingLogs.length < MAX_PENDING_LINES) this.pendingLogs.push({ node, text, tone, t: this.time })
      },
      print: (text, tone = 'info') => this.print(text, tone),
    }
    this.reset()
  }

  /** Control values, failed parts and active mission. Call before reset() to restart with new settings. */
  setInput(input: EngineInput) {
    this.input = input
    this.failed = new Set(input.failed)
  }

  /** Start over: fresh scenario state, no packets, time 0. The learner's code (if deployed) starts fresh too. */
  reset() {
    this.time = 0
    this.rand = mulberry32(this.seed)
    this.packets = []
    this.spikeUntil = -1
    this.mission = null
    this.pendingLogs = []
    this.lastConfigKey = ''
    this.flow = new Map()
    this.state = this.scenario.init(this.scene, this.input.params)
    if (this.policyFactory) this.installPolicy(this.policyFactory)
  }

  /**
   * Deploy the learner's code (a factory that builds the lab's policy object),
   * or pass null to go back to the built-in behaviour. Returns an error message
   * if the code could not be started.
   */
  setPolicy(factory: (() => unknown) | null): string | null {
    this.policyError = null
    this.policyFactory = null
    this.policy = undefined
    if (factory) this.installPolicy(factory)
    return this.policyError
  }

  /** Advance the simulation by `dt` seconds. */
  step(dt: number, input?: EngineInput) {
    if (input) this.setInput(input)
    const steps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP))
    const h = dt / steps
    for (let i = 0; i < steps; i++) {
      this.time += h
      const ctx = this.context()
      try {
        this.scenario.tick(this.state, ctx, h)
        this.advance(h, ctx)
        this.checkMission(h, ctx)
      } catch (e) {
        this.fail(e)
        return
      }
    }
  }

  /** Run a terminal command declared in scene.json. */
  command(id: string) {
    const spec = this.scene.sim?.commands?.find((c) => c.id === id)
    if (!spec) {
      this.print(`command not found: ${id}`, 'err')
      return
    }
    this.pendingTerm.push({ text: `$ ${spec.cmd}`, tone: 'cmd' })
    try {
      this.scenario.onCommand?.(this.state, id, this.context())
    } catch (e) {
      this.fail(e)
    }
  }

  /** A few seconds of heavy traffic. */
  spike(seconds = SPIKE_SECONDS) {
    this.spikeUntil = this.time + seconds
  }

  /** Print a line to the learner's terminal. */
  print(text: string, tone: Tone = 'info') {
    if (this.pendingTerm.length < MAX_PENDING_LINES) this.pendingTerm.push({ text, tone })
  }

  /** Number of packets currently in the system. */
  get packetCount() {
    return this.packets.length
  }

  /** Packets to draw right now. */
  frame(): Frame {
    const count = this.packets.length
    const positions = new Float32Array(count * 3)
    const colors = new Float32Array(count * 3)
    const scales = new Float32Array(count)
    const tags: PacketTag[] = []

    this.packets.forEach((p, i) => {
      let x: number, y: number, z: number
      let scale = p.trip.tag ? 1.6 : 1
      let tag = p.returning ? (p.trip.backTag ?? p.trip.tag) : p.trip.tag
      let tone: Tone = p.trip.tagTone ?? (p.returning ? 'ok' : 'info')
      if (p.delay > 0) {
        x = 0
        y = -10
        z = 0
        scale = 0
        tag = undefined
      } else if (p.dying > 0) {
        const at = p.path[p.seg]
        x = at[0]
        y = PACKET_Y + 0.3
        z = at[2]
        scale *= 1.8 * (p.dying / DROP_TIME)
        tag = p.trip.dropTag ?? tag
        tone = 'err'
      } else {
        const a = p.path[p.seg]
        const b = p.path[p.seg + 1]
        const t = this.input.still ? 1 : p.t
        x = a[0] + (b[0] - a[0]) * t
        y = PACKET_Y
        z = a[2] + (b[2] - a[2]) * t
      }
      positions.set([x, y, z], i * 3)
      colors.set(p.dying > 0 ? RED : p.rgb, i * 3)
      scales[i] = scale
      if (tag && tags.length < MAX_TAGS) tags.push({ x, y, z, text: tag, tone })
    })
    return { count, positions, colors, scales, tags }
  }

  /** State for the UI. Log and terminal lines are handed over once: the next call returns only newer ones. */
  drain(): UiUpdate {
    const ctx = this.context()
    let stats: Stat[] = []
    let loads: Record<string, number> = {}
    let files: ConfigFile[] = []
    let cut: [string, string][] = []
    try {
      stats = this.scenario.stats?.(this.state, ctx) ?? []
      loads = this.scenario.loads?.(this.state) ?? {}
      files = this.scenario.config?.(this.state, ctx) ?? []
      cut = this.scenario.cutEdges?.(this.input.params) ?? []
    } catch (e) {
      this.fail(e)
    }
    stats = [...stats, ...this.partStats(stats)]
    const key = JSON.stringify(files)
    const config = key === this.lastConfigKey ? null : files
    this.lastConfigKey = key

    const update: UiUpdate = {
      time: this.time,
      stats,
      loads,
      cut,
      logs: this.pendingLogs,
      terminal: this.pendingTerm,
      config,
      mission: this.mission ? { ...this.mission } : null,
      policyActive: this.policy !== undefined,
      policyError: this.policyError,
    }
    this.pendingLogs = []
    this.pendingTerm = []
    return update
  }

  // ---------------------------------------------------------------- internals

  private context(): SimContext {
    const ctx = this.ctx as { -readonly [K in keyof SimContext]: SimContext[K] }
    ctx.params = this.input.params
    ctx.failed = this.failed
    ctx.time = this.time
    ctx.traffic = this.time < this.spikeUntil ? SPIKE_FACTOR : 1
    ctx.policy = this.policy
    return ctx
  }

  /** Count one request sent by, or arriving at, a part. */
  private count(node: string) {
    let meter = this.flow.get(node)
    if (!meter) this.flow.set(node, (meter = new RateMeter()))
    meter.mark(this.time)
  }

  /**
   * A live number for every part the scenario gave none: a client shows what it sends each second, any other
   * part what reaches it. So every part on the stage says what it is doing, without each lesson counting it.
   */
  private partStats(own: Stat[]): Stat[] {
    const has = new Set(own.map((s) => s.node))
    return this.scene.nodes
      .filter((n) => !has.has(n.id) && isPresent(n, this.input.params))
      .map((n) => {
        const rate = this.flow.get(n.id)?.rate(this.time) ?? 0
        return { node: n.id, label: this.clients.has(n.id) ? 'Sent / s' : 'Requests / s', value: num(rate), num: rate }
      })
  }

  private emit(trip: Trip) {
    if (this.packets.length >= MAX_PACKETS) return
    const path: Vec3[] = []
    for (const id of trip.hops) {
      const pos = this.positions.get(id)
      if (!pos) throw new Error(`A trip goes through "${id}", which is not a part in this scene.`)
      path.push(pos)
    }
    if (path.length < 2) return
    if (!trip.reply && this.clients.has(trip.hops[0])) this.count(trip.hops[0])
    this.packets.push({
      trip,
      path,
      seg: 0,
      t: 0,
      delay: trip.delay ?? 0,
      returning: false,
      dying: 0,
      dead: false,
      rgb: hexToLinear(trip.color),
    })
  }

  private advance(dt: number, ctx: SimContext) {
    // Callbacks may emit new packets; those start moving on the next step.
    const moving = this.packets.length
    for (let i = 0; i < moving; i++) {
      const p = this.packets[i]
      if (p.delay > 0) {
        p.delay -= dt
        continue
      }
      if (p.dying > 0) {
        p.dying -= dt
        if (p.dying <= 0) p.dead = true
        continue
      }
      const a = p.path[p.seg]
      const b = p.path[p.seg + 1]
      const length = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1
      p.t += (SPEED * (p.trip.speed ?? 1) * dt) / length
      if (p.t < 1) continue

      // Reached the next hop.
      p.seg++
      p.t = 0
      const atEnd = p.seg >= p.path.length - 1
      if (p.returning) {
        if (atEnd) {
          p.dead = true
          this.scenario.onReturn?.(this.state, p.trip, ctx)
        }
        continue
      }
      // A request has reached this part. One that is turned away here still reached it, unless the part is down.
      const here = p.trip.hops[p.seg]
      if (!p.trip.reply && !(p.trip.dropAt === p.seg && this.failed.has(here))) this.count(here)
      if (p.trip.dropAt === p.seg) {
        p.dying = DROP_TIME
        this.scenario.onArrive?.(this.state, p.trip, ctx, true)
      } else if (atEnd) {
        this.scenario.onArrive?.(this.state, p.trip, ctx, false)
        if (p.trip.back) {
          p.returning = true
          p.path = [...p.path].reverse()
          p.seg = 0
          p.rgb = hexToLinear(p.trip.backColor ?? p.trip.color)
        } else {
          p.dead = true
        }
      }
    }
    if (this.packets.some((p) => p.dead)) this.packets = this.packets.filter((p) => !p.dead)
  }

  private checkMission(dt: number, ctx: SimContext) {
    const active = this.input.mission
    if (!active) {
      this.mission = null
      return
    }
    if (!this.mission || this.mission.id !== active.id) {
      this.mission = { id: active.id, progress: 0, held: 0, hold: active.hold, done: false }
    }
    const m = this.mission
    if (m.done) return
    const result = this.scenario.checks?.[active.id]?.(this.state, ctx)
    m.progress = result === true ? 1 : typeof result === 'number' ? clamp01(result) : 0
    m.held = m.progress >= 1 ? m.held + dt : 0
    if (m.held >= m.hold) m.done = true
  }

  private installPolicy(factory: () => unknown) {
    try {
      this.policy = factory()
      this.policyFactory = factory
    } catch (e) {
      this.policy = undefined
      this.policyFactory = null
      this.policyError = describe(e)
    }
  }

  /**
   * Something threw. With the learner's code deployed, that code is the cause:
   * stop it, say why, and restart the scenario on the built-in behaviour.
   * Otherwise it is a bug in the lesson and must not be hidden.
   */
  private fail(e: unknown) {
    if (this.policy === undefined) throw e
    this.policyError = describe(e)
    this.policy = undefined
    this.policyFactory = null
    this.packets = []
    this.state = this.scenario.init(this.scene, this.input.params)
  }
}
