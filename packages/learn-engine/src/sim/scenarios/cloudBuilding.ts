import type { Params } from '../../types'
import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, SPEED, every, p } from '../types'
import { CLOUD_BUILD_TOPICS, type CloudBuildTopic } from './cloudBuildingTopics'

const result = (label: string, value: number, detail: string, trace: string[]) => ({ label, value, detail, trace })

const SPINE_IDS = ['a', 'b', 'c', 'control']

function fabricPaths(params: Params) {
  const count = p(params, 'spines', 2)
  const failures = p(params, 'failed', 0)
  return SPINE_IDS.slice(0, count).map((id, i) => ({ id, name: `Spine ${i + 1}`, up: i >= failures }))
}

/**
 * RFC 7938 section 8.2.1: when one of two equal-cost links fails, the remaining link carries double the load. `load` is
 * the offered cross-leaf traffic as a percentage of the full fabric's capacity; ECMP spreads it over the surviving
 * spines. Section 7.1: a physical link failure is often detected in milliseconds (fast fallover); relying on the BGP
 * hold timer, whose minimum is three seconds, leaves convergence "on the order of multiple seconds".
 */
export function fabricLoad(params: Params) {
  const paths = fabricPaths(params)
  const up = paths.filter((path) => path.up).length
  const load = Number(p(params, 'load', 40))
  const linkUse = up ? Math.round((load * paths.length) / up) : 0
  const detect = String(p(params, 'detect', 'link'))
  return { up, load, linkUse, overloaded: up > 0 && linkUse > 100, detect, detectText: detect === 'hold' ? '3 s or more' : 'milliseconds' }
}

/** The leaf-spine lesson's reading: which equal-cost paths through the spines are still announced. */
export function fabricReading(params: Params) {
  const paths = fabricPaths(params)
  return result('Available fabric paths', paths.filter(({ up }) => up).length, 'Two leaves; equal-cost example',
    paths.map(({ name, up }) => `Leaf A → ${name} → Leaf B: ${up ? 'available' : 'withdrawn'}`))
}
// ── Multi-tenancy and isolation: two Firecracker microVMs on one host, separated by cgroup v2 CPU controls ──

export type TenantIsolation = 'none' | 'weight' | 'max' | 'cpuset'
export const HOST_CORES = 4
export const TENANT_SERVICE_MS = 5
export const B_MAX_CORES = 2
/**
 * Tenant A runs a single-threaded Node.js API in microVM A: each request needs 5 ms of CPU, so `load` requests a second
 * need load / 200 of a core, and it can never use more than one core. Tenant B runs `threads` busy threads in microVM B.
 * The host has 4 cores. none: every vCPU thread in one cgroup, so CFS shares the cores per thread. weight: each VM in
 * its own cgroup with cpu.weight 100, so each is entitled to half the host. max: as weight, plus cpu.max caps B at 2
 * cores. cpuset: A pinned to core 0, B to cores 1-3. A's mean latency is the M/M/1 estimate 5 ms / (1 - utilisation).
 */
export function tenantRun(isolation: TenantIsolation, threads: number, load: number) {
  const demandA = load / 200
  let capA = 1, capB = threads
  if (isolation === 'none') { const runnable = 1 + threads; capA = runnable > HOST_CORES ? HOST_CORES / runnable : 1; capB = HOST_CORES - Math.min(demandA, capA) }
  else if (isolation === 'weight') { capA = Math.min(1, HOST_CORES / 2 + Math.max(0, HOST_CORES / 2 - threads)); capB = HOST_CORES - Math.min(demandA, capA) }
  else if (isolation === 'max') { capA = 1; capB = Math.min(B_MAX_CORES, HOST_CORES - Math.min(demandA, 1)) }
  else { capA = 1; capB = HOST_CORES - 1 }
  const usedA = Math.min(demandA, capA), usedB = Math.min(threads, capB)
  const rho = demandA / capA
  const overloaded = rho >= 1
  const latency = overloaded ? -1 : Math.round(TENANT_SERVICE_MS / (1 - rho))
  const served = Math.round(Math.min(load, capA * 200))
  const r2 = (x: number) => Math.round(x * 100) / 100
  return { capA: r2(capA), usedA: r2(usedA), usedB: r2(usedB), idle: r2(HOST_CORES - usedA - usedB), rho: r2(rho), overloaded, latency, served, timeouts: load - served, throttled: isolation === 'max' && threads > B_MAX_CORES }
}
function tenantParams(params: Params) {
  return [p(params, 'isolation', 'none') as TenantIsolation, p(params, 'threads', 8), p(params, 'load', 150)] as const
}
function tleg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((node) => node.id === from)?.pos, b = ctx.scene.nodes.find((node) => node.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}
function tenantCycle(round: number, ctx: SimContext) {
  const [isolation, threads, load] = tenantParams(ctx.params)
  const run = tenantRun(isolation, threads, load)
  // tenant A: one request a cycle, timed out in proportion to what the CPU share cannot serve
  const timedOut = run.overloaded && (round % 10) < Math.round((10 * run.timeouts) / load)
  const t = tleg(ctx, 'users', 'vmA')
  ctx.emit({ hops: ['users', 'vmA'], color: COLORS.request, tag: round % 3 === 0 ? 'GET /cart' : undefined })
  ctx.emit({ hops: ['vmA', 'host'], color: COLORS.sync, tag: round % 4 === 0 ? 'vCPU' : undefined, delay: t, back: true, backColor: COLORS.sync })
  ctx.emit({ hops: ['vmA', 'users'], color: timedOut ? COLORS.error : run.latency > 15 ? COLORS.miss : COLORS.hit, tag: timedOut ? '504' : round % 3 === 0 ? `${run.latency} ms` : undefined, reply: true, delay: t + tleg(ctx, 'vmA', 'host') * 2 + 0.1 })
  if (timedOut && round % 5 === 0) ctx.log('vmA', `upstream timed out (504): event loop got ${run.capA} of a core, needs ${load / 200}`, 'err')
  // tenant B: batch work keeps its vCPUs busy
  if (round % 2 === 0 && threads > 0) {
    ctx.emit({ hops: ['jobs', 'vmB'], color: COLORS.request, tag: round % 6 === 0 ? `${threads} threads` : undefined })
    ctx.emit({ hops: ['vmB', 'host'], color: COLORS.sync, delay: 0.2, back: true, backColor: run.throttled ? COLORS.miss : COLORS.sync, backTag: run.throttled && round % 6 === 0 ? 'throttled' : undefined })
  }
  if (round % 8 === 0) {
    ctx.emit({ hops: ['prom', 'host'], color: COLORS.sync, tag: 'scrape', back: true, backColor: COLORS.sync })
    ctx.log('prom', `cpu.stat  A usage ${run.usedA} cores  B usage ${run.usedB} cores${run.throttled ? '  B nr_throttled rising' : ''}  idle ${run.idle}`, run.overloaded ? 'warn' : 'info')
  }
  return 0.7
}
function tenantStats(ctx: SimContext): Stat[] {
  const [isolation, threads, load] = tenantParams(ctx.params)
  const run = tenantRun(isolation, threads, load)
  return [
    { node: 'vmA', label: 'Latency', value: run.overloaded ? 'overload' : `${run.latency} ms`, num: run.latency, tone: run.overloaded ? 'bad' : run.latency > 15 ? 'neutral' : 'good' },
    { node: 'vmA', label: 'CPU for A', value: String(run.capA), num: run.capA },
    { node: 'users', label: 'Timeouts/s', value: String(run.timeouts), num: run.timeouts, tone: run.timeouts ? 'bad' : 'good' },
    { node: 'vmB', label: 'Cores for B', value: String(run.usedB), num: run.usedB },
    { node: 'host', label: 'Idle cores', value: String(run.idle), num: run.idle },
    { node: 'jobs', label: 'Threads', value: String(threads), num: threads },
  ]
}
function tenantConfig(ctx: SimContext): ConfigFile[] {
  const [isolation, threads, load] = tenantParams(ctx.params)
  const run = tenantRun(isolation, threads, load)
  const files: Record<TenantIsolation, string> = {
    none: '# both microVMs\' vCPU threads in one cgroup\n/sys/fs/cgroup/firecracker/cgroup.procs: <A threads> <B threads>',
    weight: '/sys/fs/cgroup/firecracker/vm-a/cpu.weight: 100\n/sys/fs/cgroup/firecracker/vm-b/cpu.weight: 100',
    max: `/sys/fs/cgroup/firecracker/vm-a/cpu.weight: 100\n/sys/fs/cgroup/firecracker/vm-b/cpu.weight: 100\n/sys/fs/cgroup/firecracker/vm-b/cpu.max: ${B_MAX_CORES * 100000} 100000`,
    cpuset: '/sys/fs/cgroup/firecracker/vm-a/cpuset.cpus: 0\n/sys/fs/cgroup/firecracker/vm-b/cpuset.cpus: 1-3',
  }
  return [
    { node: 'host', path: 'cgroup v2 files (host)', text: files[isolation] },
    { node: 'vmA', path: 'tenant A: what it gets', text: `load ${load} req/s x ${TENANT_SERVICE_MS} ms = ${load / 200} cores needed\nCPU available ${run.capA} cores, utilisation ${run.rho}\n${run.overloaded ? `overloaded: ${run.served} req/s served, ${run.timeouts} req/s time out` : `mean latency 5 / (1 - ${run.rho}) = ${run.latency} ms`}` },
    { node: 'vmB', path: 'tenant B: what it gets', text: `${threads} busy threads, ${run.usedB} cores used${run.throttled ? `\ncpu.max caps it at ${B_MAX_CORES} cores: throttled` : ''}\nhost idle: ${run.idle} cores` },
  ]
}
interface TenantState { signature: string; cursor: number; elapsed: number; next: number }
function tenantScenario(): Scenario<TenantState> {
  return {
    init: () => ({ signature: '', cursor: 0, elapsed: 0, next: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (signature !== state.signature) Object.assign(state, { signature, cursor: 0, elapsed: 0, next: 0 })
      state.elapsed += dt
      if (state.elapsed >= state.next) state.next = state.elapsed + tenantCycle(state.cursor++, ctx)
    },
    stats: (_state, ctx) => tenantStats(ctx),
    config: (_state, ctx) => tenantConfig(ctx),
  }
}

interface State { timer: { t: number }; cursor: number; signature: string }
export function cloudBuildingScenario(topic: CloudBuildTopic): Scenario<State> {
  if (CLOUD_BUILD_TOPICS[topic] === 'tenant') return tenantScenario() as unknown as Scenario<State>
  return {
    init: () => ({ timer: { t: 0 }, cursor: 0, signature: '' }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (signature !== state.signature) { state.signature = signature; state.cursor = 0; state.timer.t = 0 }
      const available = fabricPaths(ctx.params).filter(({ up }) => up)
      if (!available.length) return
      every(state.timer, ctx.traffic * 2, dt, () => {
        const path = available[state.cursor % available.length]
        ctx.emit({ hops: ['client', path.id, 'result'], color: COLORS.request, tag: `via ${path.name}` })
        state.cursor++
      })
    },
    stats(_state, ctx): Stat[] {
      const observation = fabricReading(ctx.params)
      const f = fabricLoad(ctx.params)
      return [
        { node: 'result', label: observation.label, value: String(observation.value), num: observation.value },
        { node: 'client', label: 'Spine link use', value: f.up ? `${f.linkUse}%` : 'none', num: f.linkUse, tone: f.overloaded || !f.up ? 'bad' : 'good' },
        { node: 'client', label: 'Failure detected in', value: f.detectText, tone: f.detect === 'hold' ? 'bad' : 'good' },
        ...fabricPaths(ctx.params).map(({ id, up, name }): Stat => ({
          node: id, label: 'Route', value: up ? 'Available' : 'Withdrawn', tone: up ? 'good' : 'bad',
          failure: up ? undefined : `${name} withdrawn`,
        })),
      ]
    },
    config(_state, ctx) {
      const observation = fabricReading(ctx.params)
      const f = fabricLoad(ctx.params)
      return [{ node: 'client', path: 'ecmp', text: `${observation.trace.join('\n')}\noffered load ${f.load}% of full fabric over ${f.up} path${f.up === 1 ? '' : 's'}: ${f.up ? `${f.linkUse}% per spine link` : 'no route'}\nfailure detection: ${f.detect === 'hold' ? 'BGP hold timer (minimum 3 s)' : 'link-down trigger (fast fallover)'}` }]
    },
    cutEdges: (params) => fabricPaths(params).filter(({ up }) => !up)
      .flatMap(({ id }): [string, string][] => [['client', id], [id, 'result']]),
  }
}
