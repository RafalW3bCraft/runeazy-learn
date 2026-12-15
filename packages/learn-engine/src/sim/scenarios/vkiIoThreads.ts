import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── I/O threads in Valkey: the main thread runs every command, I/O threads read, parse and write ──
//
// valkey.conf (9.2.2), THREADED I/O: the server is mostly single threaded; with io-threads > 1 "we use threads for
// reads and writes, that is to thread the write and read syscall and transfer the client buffers to the socket and to
// enable threading of reads and protocol parsing". Threading is off by default (io-threads 1: "will just use the main
// thread as usual"); enable it only on machines with at least 3 cores, "leaving at least one spare core", and only when
// the instance already uses a large share of its CPU. src/config.c (9.2.2): io-threads 1 to IO_THREADS_MAX_NUM (256),
// default 1, MODIFIABLE since 9.0 (IMMUTABLE and at most 128 in 8.0). Valkey blog, "Unlock 1 Million RPS" part 2:
// --io-threads counts the main thread, so io-threads 9 starts 8 I/O threads.
// src/io_threads.c (9.2.2): the main thread puts read, write, poll, accept and free jobs on a shared queue that every
// active I/O thread pulls from; ioThreadReadQueryFromClient (networking.c) reads the socket into the query buffer and
// parses it; the command itself still runs on the main thread. Replicas, the primary link, blocked clients and the Lua
// debugger are kept on the main thread (trySendReadToIOThreads). Since 9.1 the threads start only when the main thread
// is active more than 30% of the time (IO_IGNITION_MAIN_THREAD_ACTIVE_PERCENT); more are woken while the shared queue
// holds more than one job on average (sampled every 10 ms), and one is put to sleep after the queue was empty and
// 1000 ms (IO_COOLDOWN_MS) passed since the last change. Valkey 8.0 scaled by events per thread instead
// (events-per-io-thread, default 2). INFO (valkey.io/commands/info): io_threads_active; used_active_time_main_thread
// and used_active_time_io_thread_N, added in 9.1, show spare capacity better than CPU time, because Valkey
// busy-waits when I/O threads are used and CPU time looks near 100%. The blog measured Valkey 7.2 at 360K SET/s and
// Valkey 8 with 8 I/O threads and prefetching at 1.19M, 650 clients, 512-byte values.
//
// The story: 500 clients send one command at a time (no pipelining) to one Valkey node, enough to keep it busy.
// Simplifications, all this example's: each request costs a fixed amount of I/O work (read, parse, write and its share
// of epoll_wait: 2 us for a SET with a 512-byte value, 12 us for a GET of a 64 KB value) and of command work on the
// main thread (0.8 us for SET or GET, 25 us for the EVALSHA script); handing a request to an I/O thread and back costs
// the main thread 0.05 us; I/O work costs the same on any thread. The scaler is taken to settle on the number of I/O
// threads the main thread can keep busy. One vCPU is left to the kernel and its network work; when more threads run
// than the other vCPUs, each thread gets an equal share of a core. Prefetching, TLS, cache effects and latency
// percentiles are described, not modelled.

export type VkioCommand = 'set' | 'big' | 'lua'
export interface VkioSetup { threads: number; command: VkioCommand; vcpus: number }

/** This example's: clients, each with one request in flight. */
export const VKIO_CLIENTS = 500
/** This example's: main-thread cost of handing one request to an I/O thread and taking it back, in microseconds. */
export const VKIO_HANDOFF_US = 0.05
/** This example's per-request costs in microseconds. */
export const VKIO_COMMANDS: Record<VkioCommand, { name: string; io: number; exec: number }> = {
  set: { name: 'SET, 512-byte value', io: 2, exec: 0.8 },
  big: { name: 'GET, 64 KB value', io: 12, exec: 0.8 },
  lua: { name: 'EVALSHA, a 25 µs script', io: 2, exec: 25 },
}

export function vkioParams(params: Params): VkioSetup {
  const c = String(p(params, 'command', 'set'))
  return {
    threads: Math.max(1, Math.round(Number(p(params, 'threads', 1)))),
    command: (c === 'big' || c === 'lua' ? c : 'set') as VkioCommand,
    vcpus: Math.max(2, Math.round(Number(p(params, 'vcpus', 16)))),
  }
}

function rate(s: VkioSetup) {
  const cmd = VKIO_COMMANDS[s.command]
  const cores = s.vcpus - 1
  if (s.threads === 1) {
    const perReq = cmd.io + cmd.exec
    return { x: 1e6 / perReq, active: 0, share: 1, perReq, mainCap: 1e6 / perReq, ioCap: 0 }
  }
  const configured = s.threads - 1
  const perReq = cmd.exec + VKIO_HANDOFF_US
  // The scaler wakes I/O threads while their queue backs up: until the I/O threads can feed the main thread.
  const active = Math.min(configured, Math.ceil(cmd.io / perReq - 1e-9))
  const share = Math.min(1, cores / (1 + active))
  const mainCap = (1e6 / perReq) * share
  const ioCap = ((active * 1e6) / cmd.io) * share
  return { x: Math.min(mainCap, ioCap), active, share, perReq, mainCap, ioCap }
}

export function vkioOutcome(s: VkioSetup) {
  const cmd = VKIO_COMMANDS[s.command]
  const r = rate(s)
  const base = rate({ ...s, threads: 1 })
  const throughput = Math.round(r.x / 1000) * 1000
  const speedup = Math.round((r.x / base.x) * 10) / 10
  const latencyMs = Math.round((VKIO_CLIENTS / r.x) * 1000 * 100) / 100
  // Wall-clock busy time: a thread that only gets part of a core is busy for longer.
  const mainActive = Math.min(100, Math.round((r.x * r.perReq) / 1e6 / r.share * 100))
  const ioActive = r.active ? Math.min(100, Math.round((r.x * cmd.io) / 1e6 / r.active / r.share * 100)) : 0
  const running = 1 + r.active
  const cores = s.vcpus - 1
  let bottleneck: string
  if (r.share < 1) bottleneck = 'CPU cores shared'
  else if (s.threads === 1) bottleneck = 'main thread, doing I/O'
  else if (r.ioCap < r.mainCap - 1e-6) bottleneck = 'I/O threads'
  else bottleneck = 'main thread, commands'
  return {
    ...s,
    command: cmd.name,
    io: cmd.io,
    exec: cmd.exec,
    throughput,
    speedup,
    latencyMs,
    mainActive,
    mainPerReq: Math.round(r.perReq * 100) / 100,
    configuredIo: s.threads - 1,
    activeIo: r.active,
    ioActive,
    running,
    cores,
    share: Math.round(r.share * 100),
    bottleneck,
    ioCpu: r.active ? 100 : 0,
  }
}

type Step = (ctx: SimContext) => void

function vkioSteps(s: VkioSetup): Step[] {
  const o = vkioOutcome(s)
  const tag = s.command === 'big' ? 'GET img:42' : s.command === 'lua' ? 'EVALSHA 3f1a.. 1 cart:7' : 'SET user:42 (512 B)'
  const reply = s.command === 'big' ? '64 KB bulk string' : s.command === 'lua' ? 'script reply' : '+OK'
  const read: Step = (ctx) => {
    if (s.threads === 1) {
      ctx.emit({ hops: ['clients', 'main'], color: COLORS.request, tag })
      ctx.log('main', 'io-threads 1: the main thread reads and parses every socket itself', 'info')
    } else {
      ctx.emit({ hops: ['clients', 'io'], color: COLORS.request, tag })
      ctx.emit({ hops: ['main', 'io'], color: COLORS.sync, tag: 'read job (shared queue)', delay: 0.2 })
      ctx.log('io', `${o.activeIo} of ${o.configuredIo} I/O threads active: read the socket, parse RESP`, 'info')
    }
  }
  const parsed: Step = (ctx) => {
    if (s.threads === 1) {
      ctx.log('main', `${o.io} µs of I/O work per request on the main thread`, 'warn')
      ctx.emit({ hops: ['cpu', 'main'], color: COLORS.sync, tag: 'one core' })
    } else {
      ctx.emit({ hops: ['io', 'main'], color: COLORS.sync, tag: 'parsed command' })
      ctx.log('io', 'parsed commands go back to the main thread', 'info')
    }
  }
  const exec: Step = (ctx) => {
    ctx.emit({ hops: ['main', 'keys'], color: COLORS.request, tag: s.command === 'lua' ? 'script: 25 µs' : 'lookupKey', back: true, backColor: COLORS.hit, backTag: 'value' })
    ctx.log('main', `main thread runs the command: ${o.exec} µs; active ${o.mainActive}%`, o.mainActive >= 100 ? 'warn' : 'info')
    if (o.bottleneck.startsWith('main thread, commands')) ctx.log('main', 'the main thread is the limit: more I/O threads add nothing', 'warn')
  }
  const write: Step = (ctx) => {
    if (s.threads === 1) {
      ctx.emit({ hops: ['main', 'clients'], color: COLORS.hit, tag: reply })
    } else {
      ctx.emit({ hops: ['main', 'io'], color: COLORS.sync, tag: 'write job' })
      ctx.emit({ hops: ['io', 'clients'], color: COLORS.hit, tag: reply, delay: 0.3 })
    }
    ctx.log('clients', `${o.throughput} requests a second, ${o.speedup}x io-threads 1`, 'ok')
  }
  const cores: Step = (ctx) => {
    if (o.share < 100) {
      ctx.emit({ hops: ['cpu', 'main'], color: COLORS.error, tag: `${o.share}% of a core` })
      if (s.threads > 1) ctx.emit({ hops: ['cpu', 'io'], color: COLORS.error, tag: `${o.share}% of a core`, delay: 0.2 })
      ctx.log('cpu', `${o.running} busy threads on ${o.cores} vCPUs: each gets ${o.share}% of a core`, 'err')
    } else {
      ctx.emit({ hops: ['cpu', 'main'], color: COLORS.sync, tag: 'a core of its own' })
      ctx.log('cpu', `${o.running} busy threads on ${o.cores} vCPUs, one more left to the kernel`, 'ok')
    }
  }
  return [read, parsed, exec, write, cores, () => {}]
}

/** One stage of a request per cycle, then a pause before it repeats. */
export function vkioCycle(round: number, ctx: SimContext) {
  const steps = vkioSteps(vkioParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.4
}

export function vkioStats(ctx: SimContext): Stat[] {
  const s = vkioParams(ctx.params)
  const o = vkioOutcome(s)
  return [
    { node: 'clients', label: 'Throughput', value: `${o.throughput}/s`, num: o.throughput },
    { node: 'clients', label: 'Speedup vs io-threads 1', value: `${o.speedup}x`, num: o.speedup, tone: o.speedup >= 2 ? 'good' : 'neutral' },
    { node: 'clients', label: 'Average latency', value: `${o.latencyMs} ms`, num: o.latencyMs },
    { node: 'main', label: 'Main thread active', value: `${o.mainActive}%`, num: o.mainActive, tone: o.mainActive >= 100 ? 'bad' : 'good' },
    { node: 'main', label: 'Main thread per request', value: `${o.mainPerReq} µs`, num: o.mainPerReq },
    { node: 'main', label: 'Bottleneck', value: o.bottleneck, tone: o.share < 100 ? 'bad' : 'neutral', failure: o.share < 100 ? 'More busy threads than free vCPUs' : undefined },
    { node: 'io', label: 'Active I/O threads', value: `${o.activeIo} of ${o.configuredIo}`, num: o.activeIo },
    { node: 'io', label: 'I/O thread active time', value: `${o.ioActive}%`, num: o.ioActive },
    { node: 'io', label: 'I/O thread CPU in top', value: `${o.ioCpu}%`, num: o.ioCpu },
    { node: 'keys', label: 'Command', value: o.command },
    { node: 'keys', label: 'Command time', value: `${o.exec} µs`, num: o.exec },
    { node: 'cpu', label: 'Busy threads', value: `${o.running} on ${o.cores} vCPUs`, num: o.running },
    { node: 'cpu', label: 'CPU share per thread', value: `${o.share}%`, num: o.share, tone: o.share < 100 ? 'bad' : 'good' },
  ]
}

export function vkioConfig(ctx: SimContext): ConfigFile[] {
  const s = vkioParams(ctx.params)
  const o = vkioOutcome(s)
  return [{
    node: 'main',
    path: 'valkey.conf',
    text: [
      `io-threads ${s.threads}`,
      '# counts the main thread: ' + (s.threads === 1 ? 'no I/O threads' : `${s.threads - 1} I/O threads`),
      'prefetch-batch-max-size 16',
    ].join('\n'),
  }, {
    node: 'clients',
    path: 'this example',
    text: [
      `${VKIO_CLIENTS} clients, one request in flight each`,
      `command: ${o.command}`,
      `I/O work ${o.io} µs, command ${o.exec} µs, hand-off ${VKIO_HANDOFF_US} µs per request`,
      `${s.vcpus} vCPUs, 1 left to the kernel`,
      `throughput ${o.throughput}/s, limited by: ${o.bottleneck}`,
    ].join('\n'),
  }]
}
