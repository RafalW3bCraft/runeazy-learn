import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── ae, the Valkey event loop: one turn polls, runs the ready file events, then the due timers ──
//
// Valkey 9.2.2 src/ae.c: aeMain calls aeProcessEvents(AE_ALL_EVENTS | AE_CALL_BEFORE_SLEEP | AE_CALL_AFTER_SLEEP) in
// a loop. Each call runs beforesleep, then waits in aeApiPoll (epoll_wait on Linux, kevent on macOS and BSD) for at
// most the time until the earliest timer (usUntilEarliestTimer; epoll_wait takes milliseconds, rounded up), then
// fires every ready file event, and only then runs the time events that are due (processTimeEvents). A timer callback
// returns the milliseconds until it should run again, counted from when it returned.
// src/server.c (9.2.2): serverCron is a time event that returns 1000 / server.hz; hz defaults to 10 (CONFIG_DEFAULT_HZ,
// valkey.conf "hz 10", range 1 to 500, "a value over 100 is usually not a good idea"). run_with_period(ms) throttles
// the tasks inside it, clusterCron runs every CLUSTER_CRON_PERIOD_MS (100). Active rehashing gets at most
// 1000000 / hz / 100 microseconds per serverCron call (1 ms every 100 ms at hz 10). Since Valkey 8.1 client checks run
// in their own timer, clientsTimeProc (5 to 200 clients per call), and dynamic-hz is a deprecated, ignored setting.
// Valkey 9.2 adds event loop prioritization (ae.c aeProcessQoSEvents, aeProcessQoSEventsPreemptively; docs
// topics/clients "Event Loop Prioritization"): cluster bus, replication and slot migration links sit in a second
// multiplexer nested in the main one. Their events are drained first at the start of each turn, and while a batch of
// ordinary events runs, the loop checks once every 4 events (AE_QOS_PREEMPT_CHECK_MASK 0x03) whether
// priority-preemptive-poll-interval-us (default 2000, 0 disables) has passed since the last priority poll, and if so
// drains the priority events. Only epoll and kqueue support it.
//
// The story: one primary of a Valkey cluster under a steady load. Every loop turn the same set of client sockets is
// ready. A cluster bus PING from a peer arrives just after a priority poll, the worst moment, and serverCron comes
// due just after the poll returned.
// Simplifications, all this example's: every ready client event (one read, a pipeline of short commands, the reply
// queued) costs 10 µs on the main thread; the slow workload adds one 30 ms command (a SUNION of two big sets, say)
// as the first event of the turn; beforeSleep, the poll itself, the priority drain and the timers' own work take no
// time; the next turn starts the moment a turn ends, so PING waits and cron lateness are worst cases for one turn;
// serverCron runs hz times a second unless a turn is longer than its period, then once per turn. I/O threads are off.

export type VkaeWork = 'light' | 'burst' | 'slow'
export interface VkaeSetup { work: VkaeWork; hz: number; preempt: number }

/** This example's main-thread cost of one ready client event, in microseconds. */
export const VKAE_EVENT_US = 10
/** This example's slow command, in microseconds. */
export const VKAE_SLOW_US = 30000
/** Ready client sockets per turn for each workload (this example's). */
export const VKAE_CLIENTS: Record<VkaeWork, number> = { light: 100, burst: 2000, slow: 100 }
/** ae.h AE_QOS_PREEMPT_CHECK_MASK: the clock is checked after every 4th event. */
export const VKAE_CHECK_MASK = 3

const HZ = [1, 10, 100, 500]
const PREEMPT = [0, 500, 2000, 10000]

export function vkaeParams(params: Params): VkaeSetup {
  const w = String(p(params, 'work', 'light'))
  const hz = Number(p(params, 'hz', '10'))
  const preempt = Number(p(params, 'preempt', '2000'))
  return {
    work: (w === 'burst' || w === 'slow' ? w : 'light') as VkaeWork,
    hz: HZ.includes(hz) ? hz : 10,
    preempt: PREEMPT.includes(preempt) ? preempt : 2000,
  }
}

const r2 = (x: number) => Math.round(x * 100) / 100

export function vkaeOutcome(s: VkaeSetup) {
  const clients = VKAE_CLIENTS[s.work]
  const costs: number[] = s.work === 'slow' ? [VKAE_SLOW_US, ...Array(clients).fill(VKAE_EVENT_US)] : Array(clients).fill(VKAE_EVENT_US)
  // Walk the batch as aeProcessEvents does: after event j, if (j & 3) == 0 and the interval has passed, drain.
  let t = 0
  let last = 0
  let worstGap = 0
  let polls = 0
  for (let j = 0; j < costs.length; j++) {
    t += costs[j]
    if (s.preempt > 0 && (j & VKAE_CHECK_MASK) === 0 && t - last >= s.preempt) {
      worstGap = Math.max(worstGap, t - last)
      last = t
      polls++
    }
  }
  // The rest of the batch, then the timers; the next turn starts with a priority drain.
  worstGap = Math.max(worstGap, t - last)
  const turnMs = r2(t / 1000)
  const periodMs = Math.floor(1000 / s.hz)
  const cronPerSec = turnMs >= periodMs ? r2(1000 / turnMs) : s.hz
  return {
    ...s,
    events: costs.length,
    turnMs,
    lastClientMs: turnMs,
    pingWaitMs: r2(worstGap / 1000),
    polls,
    periodMs,
    cronLateMs: turnMs,
    cronPerSec: Math.round(cronPerSec),
    idleTimeoutMs: periodMs,
    rehashUs: Math.floor(1000000 / s.hz / 100),
    preempted: polls > 0,
    slowBlocks: s.work === 'slow',
  }
}

const workName: Record<VkaeWork, string> = {
  light: '100 ready clients',
  burst: '2000 ready clients',
  slow: '100 clients and one 30 ms command',
}

const ms = (x: number) => `${x} ms`

type Step = (ctx: SimContext) => void

function vkaeSteps(s: VkaeSetup): Step[] {
  const o = vkaeOutcome(s)
  const poll: Step = (ctx) => {
    ctx.emit({ hops: ['clients', 'loop'], color: COLORS.request, tag: 'GET, SET pipeline' })
    ctx.emit({ hops: ['clients', 'loop'], color: COLORS.request, tag: 'ready socket', delay: 0.2 })
    ctx.emit({ hops: ['peer', 'loop'], color: COLORS.sync, tag: 'priority events first', delay: 0.3 })
    ctx.log('loop', `beforeSleep, then epoll_wait returns ${o.events} ready client events`, 'info')
  }
  const batch: Step = (ctx) => {
    if (s.work === 'slow') {
      ctx.emit({ hops: ['clients', 'loop'], color: COLORS.miss, tag: 'SUNION, 30 ms' })
      ctx.log('loop', 'event 0: one 30 ms command; nothing can run until it returns', 'warn')
    } else {
      ctx.emit({ hops: ['clients', 'loop'], color: COLORS.request, tag: `${o.events} events x 10 µs` })
    }
    ctx.emit({ hops: ['peer', 'loop'], color: COLORS.sync, tag: 'cluster bus PING', back: true, backColor: o.pingWaitMs > 5 ? COLORS.miss : COLORS.hit, backTag: `PONG after ${o.pingWaitMs} ms`, delay: 0.4 })
    if (o.preempted) ctx.log('peer', `${o.polls} preemptive polls this turn; the PING waits at most ${o.pingWaitMs} ms`, o.pingWaitMs > 5 ? 'warn' : 'ok')
    else ctx.log('peer', s.preempt === 0 ? `preemption off: the PING waits for the whole ${o.turnMs} ms batch` : `the batch is shorter than ${s.preempt} µs: the PING waits for the next turn, ${o.pingWaitMs} ms`, o.pingWaitMs > 5 ? 'warn' : 'info')
  }
  const timers: Step = (ctx) => {
    ctx.emit({ hops: ['loop', 'timers'], color: o.cronLateMs > 5 ? COLORS.miss : COLORS.sync, tag: `serverCron, ${o.cronLateMs} ms late` })
    ctx.emit({ hops: ['loop', 'timers'], color: COLORS.sync, tag: 'clientsTimeProc', delay: 0.3 })
    ctx.log('timers', `time events run after the batch: up to ${o.cronLateMs} ms late; serverCron ${o.cronPerSec} times a second at hz ${s.hz}`, o.cronLateMs > 5 ? 'warn' : 'info')
  }
  const replies: Step = (ctx) => {
    ctx.emit({ hops: ['loop', 'clients'], color: COLORS.hit, tag: 'replies' })
    ctx.log('clients', `the last ready client is served ${o.lastClientMs} ms into the turn`, o.lastClientMs > 5 ? 'warn' : 'ok')
  }
  return [poll, batch, timers, replies, () => {}]
}

/** One phase of a loop turn per cycle, then a pause before it repeats. */
export function vkaeCycle(round: number, ctx: SimContext) {
  const steps = vkaeSteps(vkaeParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkaeStats(ctx: SimContext): Stat[] {
  const s = vkaeParams(ctx.params)
  const o = vkaeOutcome(s)
  return [
    { node: 'clients', label: 'Ready events per turn', value: String(o.events), num: o.events },
    { node: 'clients', label: 'Last client served after', value: ms(o.lastClientMs), num: o.lastClientMs, tone: o.lastClientMs > 5 ? 'bad' : 'good' },
    { node: 'loop', label: 'Loop turn length', value: ms(o.turnMs), num: o.turnMs, tone: o.turnMs > 5 ? 'bad' : 'good' },
    { node: 'loop', label: 'Idle poll timeout', value: ms(o.idleTimeoutMs), num: o.idleTimeoutMs },
    { node: 'peer', label: 'Cluster PING waits', value: ms(o.pingWaitMs), num: o.pingWaitMs, tone: o.pingWaitMs > 5 ? 'bad' : 'good' },
    { node: 'peer', label: 'Priority polls per turn', value: String(o.polls), num: o.polls },
    { node: 'timers', label: 'serverCron period', value: ms(o.periodMs), num: o.periodMs },
    { node: 'timers', label: 'Cron lateness, worst case', value: ms(o.cronLateMs), num: o.cronLateMs, tone: o.cronLateMs > 5 ? 'bad' : 'neutral' },
    { node: 'timers', label: 'serverCron runs a second', value: String(o.cronPerSec), num: o.cronPerSec, tone: o.cronPerSec < s.hz ? 'bad' : 'neutral' },
    { node: 'timers', label: 'Rehash budget per cron', value: `${o.rehashUs} µs`, num: o.rehashUs },
  ]
}

export function vkaeConfig(ctx: SimContext): ConfigFile[] {
  const s = vkaeParams(ctx.params)
  const o = vkaeOutcome(s)
  return [{
    node: 'loop',
    path: 'valkey.conf',
    text: [
      'cluster-enabled yes',
      `hz ${s.hz}`,
      `priority-preemptive-poll-interval-us ${s.preempt}`,
      'io-threads 1',
      'latency-monitor-threshold 0',
    ].join('\n'),
  }, {
    node: 'clients',
    path: 'this example',
    text: [
      `workload: ${workName[s.work]}, every turn`,
      `each client event: ${VKAE_EVENT_US} µs on the main thread`,
      `turn: ${o.turnMs} ms of file events, then the due timers`,
      `cluster bus PING waits at most ${o.pingWaitMs} ms (${o.polls} preemptive polls)`,
      `serverCron every ${o.periodMs} ms, up to ${o.cronLateMs} ms late`,
    ].join('\n'),
  }]
}
