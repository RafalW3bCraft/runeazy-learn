import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Valkey streams with a consumer group: the pending entries list, XAUTOCLAIM and MAXLEN ~ trimming ──
//
// Valkey docs (valkey.io/commands/xreadgroup, xack, xautoclaim, xclaim, xadd, xtrim, xinfo-groups and
// valkey.io/topics/streams-intro), as read 2026-12-15: XREADGROUP with the ID > delivers entries never delivered to
// any other consumer of the group and records each one in the group's pending entries list (PEL), with its owner,
// the time it was last delivered and a delivery count. XACK removes IDs from the PEL; it names the group, not the
// consumer, and replies with how many IDs it actually removed. Nothing is redelivered by itself: a consumer must
// claim. XAUTOCLAIM key group consumer min-idle-time start [COUNT count] [JUSTID] (since 6.2) moves to the consumer
// the pending entries idle for min-idle-time, scanning at most COUNT * 10 PEL entries (COUNT defaults to 100), and
// increments their delivery count unless JUSTID is given. Claiming resets the idle time, so XCLAIM to the consumer
// that already owns an entry, with min-idle-time 0 and JUSTID, resets the idle time without counting a delivery.
// Trimming does not look at PELs: "Valkey doesn't prevent the deletion of entries that are present in the stream's
// PELs"; the PEL keeps the ID, and XAUTOCLAIM, finding an ID that is no longer in the stream, deletes it from the
// PEL and returns it in the third element of its reply (7.0+). XADD MAXLEN ~ N trims only whole macro nodes, so
// the stream keeps at least N entries, "or at most a few tens more"; with ~ and no LIMIT, at most
// 100 * stream-node-max-entries entries are trimmed per call. valkey.conf (9.2.2): stream-node-max-bytes 4096,
// stream-node-max-entries 100. src/t_stream.c (9.2.2): xautoclaimCommand (count = 100, attempts_factor = 10,
// `if (this_idle < minidle) continue`, deleted_ids), streamTrim (approx: remove a node only if
// s->length - entries >= maxlen), streamTrimByLength (limit = 100 * stream_node_max_entries).
//
// The story: the producer adds order events to the stream orders with XADD MAXLEN ~ N. The group billing has two
// consumers, c1 and c2. At t = 0 c2 reads a batch of 10 entries (XREADGROUP ... COUNT 10 STREAMS orders >). Then c2
// crashes for good, or is slow (its batch takes 45 s), or is slow but resets the idle time of the entries it holds
// every min-idle-time / 2 with XCLAIM ... JUSTID, as the Dapr Redis Streams component does. c1 runs XAUTOCLAIM orders
// billing c1 <min-idle-time> 0-0 COUNT 100 and processes and acknowledges what it gets at once.
// Simplifications, all this example's: 100 XADDs a second; entries small enough that a node closes at 100 entries,
// not 4096 bytes; c2's batch is the newest data at t = 0 and is trimmed once MAXLEN newer entries exist, that is
// after MAXLEN / 100 seconds (the up to 99 extra entries a node can keep are ignored, so a claim exactly at that
// moment still finds the entries); c1's XAUTOCLAIM runs exactly when the entries reach min-idle-time (a real loop
// checks every few seconds); a slow c2 processes the whole batch and acknowledges it at 45 s; c1 claims, processes
// and acknowledges instantly; the group keeps up with the producer, so lag and trimming of never-delivered entries
// are described, not modelled.

export type VkstreamFault = 'crash' | 'slow' | 'keepalive'
export interface VkstreamSetup { fault: VkstreamFault; idle: number; maxlen: number }

/** This example's: XADDs a second to orders. */
export const VKSTREAM_RATE = 100
/** This example's: entries c2 reads in its batch (XREADGROUP COUNT 10). */
export const VKSTREAM_BATCH = 10
/** This example's: seconds a slow c2 needs for its batch. */
export const VKSTREAM_SLOW = 45
/** valkey.conf: stream-node-max-entries 100. */
export const VKSTREAM_NODE = 100

export function vkstreamParams(params: Params): VkstreamSetup {
  const f = String(p(params, 'fault', 'crash'))
  return {
    fault: (f === 'slow' || f === 'keepalive' ? f : 'crash') as VkstreamFault,
    idle: Number(p(params, 'idle', 60)),
    maxlen: Number(p(params, 'maxlen', 10000)),
  }
}

export function vkstreamOutcome(s: VkstreamSetup) {
  const n = VKSTREAM_BATCH
  /** Seconds until c2's batch is trimmed: MAXLEN newer entries at 100 a second. */
  const window = s.maxlen / VKSTREAM_RATE
  const trimmedFirst = s.idle > window
  // When could XAUTOCLAIM take c2's entries? Only if they reach min-idle-time while still unacknowledged.
  // A keep-alive resets their idle time every min-idle-time / 2, so they never reach it while c2 runs.
  const reachesIdle = s.fault === 'crash' || (s.fault === 'slow' && s.idle < VKSTREAM_SLOW)
  const claimAt = reachesIdle ? s.idle : null
  const redelivered = reachesIdle && !trimmedFirst ? n : 0
  const deletedIds = reachesIdle && trimmedFirst ? n : 0
  const lost = s.fault === 'crash' && trimmedFirst ? n : 0
  const twice = s.fault !== 'crash' && redelivered ? n : 0
  // Keep-alive XCLAIMs run at idle/2, idle, 3*idle/2 ... while c2 works; one that runs after the trim finds the IDs
  // gone and, like XAUTOCLAIM, deletes them from the PEL.
  const half = s.idle / 2
  let keepalives = 0
  let keepaliveDropped = false
  if (s.fault === 'keepalive') {
    for (let t = half; t < VKSTREAM_SLOW; t += half) {
      keepalives++
      if (t > window) keepaliveDropped = true
    }
  }
  let c2Ack: number | null
  if (s.fault === 'crash') c2Ack = null
  else if (s.fault === 'slow') c2Ack = reachesIdle ? 0 : n
  else c2Ack = keepaliveDropped ? 0 : n
  return {
    ...s,
    window,
    trimmedFirst,
    claimAt,
    redelivered,
    deletedIds,
    lost,
    twice,
    keepalives,
    keepaliveDropped,
    c2Ack,
    deliveryCount: redelivered ? 2 : 1,
    waited: redelivered ? s.idle : null,
    minIdleMs: s.idle * 1000,
  }
}

const faultName: Record<VkstreamFault, string> = {
  crash: 'c2 crashes',
  slow: `c2 is slow: ${VKSTREAM_SLOW} s for its batch`,
  keepalive: `c2 is slow and keeps its entries alive`,
}

type Step = (ctx: SimContext) => void

function vkstreamSteps(s: VkstreamSetup): Step[] {
  const o = vkstreamOutcome(s)
  const read: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'stream'], color: COLORS.request, tag: `XADD MAXLEN ~ ${s.maxlen}`, back: true, backColor: COLORS.hit, backTag: 'entry ID' })
    ctx.emit({ hops: ['c2', 'group'], color: COLORS.request, tag: 'XREADGROUP COUNT 10 >', back: true, backColor: COLORS.hit, backTag: '10 entries', delay: 0.3 })
    ctx.emit({ hops: ['c1', 'group'], color: COLORS.request, tag: 'XREADGROUP COUNT 10 >', back: true, backColor: COLORS.hit, backTag: 'new entries', delay: 0.5 })
    ctx.log('stream', `orders gets ${VKSTREAM_RATE} XADDs a second and keeps at least ${s.maxlen} entries`, 'info')
    ctx.log('group', 't=0  c2 reads 10 entries: 10 IDs pending for c2 in the PEL, delivery count 1', 'info')
  }
  const fault: Step = (ctx) => {
    if (s.fault === 'crash') {
      ctx.emit({ hops: ['group', 'c2'], color: COLORS.request, tag: 'pending, idle 0 s', dropAt: 1, dropTag: 'c2 crashed' })
      ctx.log('c2', 't=0  c2 crashes; it never acknowledges its 10 entries', 'err')
    } else if (s.fault === 'slow') {
      ctx.emit({ hops: ['group', 'c2'], color: COLORS.miss, tag: 'pending, idle growing' })
      ctx.log('c2', `c2 is alive but needs ${VKSTREAM_SLOW} s for its batch; their idle time keeps growing`, 'warn')
    } else {
      ctx.emit({ hops: ['c2', 'group'], color: COLORS.sync, tag: `XCLAIM c2 0 ... JUSTID`, back: true, backColor: COLORS.hit, backTag: 'idle reset to 0' })
      ctx.log('c2', `every ${s.idle / 2} s c2 claims its own entries with JUSTID: idle reset, delivery count unchanged`, 'info')
    }
    ctx.log('group', 'nothing is redelivered by itself: an entry stays pending until XACK or a claim', 'info')
  }
  const trim: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'stream'], color: COLORS.request, tag: `XADD MAXLEN ~ ${s.maxlen}`, back: true, backColor: COLORS.hit, backTag: 'entry ID' })
    if (o.trimmedFirst || (s.fault !== 'crash' && o.window < VKSTREAM_SLOW)) {
      ctx.emit({ hops: ['stream', 'group'], color: COLORS.sync, tag: `t=${o.window} s: c2's node trimmed`, delay: 0.4 })
      ctx.log('stream', `t=${o.window}  ${s.maxlen} newer entries: the node with c2's batch is trimmed; the PEL keeps the IDs`, 'warn')
    } else {
      ctx.log('stream', `c2's batch stays in the stream for ${o.window} s, past the claim at ${s.idle} s`, 'ok')
    }
  }
  const claim: Step = (ctx) => {
    const tag = `XAUTOCLAIM c1 ${o.minIdleMs} 0-0`
    if (o.claimAt === null) {
      ctx.emit({ hops: ['c1', 'group'], color: COLORS.request, tag, back: true, backColor: COLORS.hit, backTag: '0-0, nothing idle enough' })
      ctx.log('c1', s.fault === 'keepalive' ? `idle never reaches ${s.idle} s: c2 resets it every ${s.idle / 2} s` : `c2 acknowledges at ${VKSTREAM_SLOW} s, before its entries are idle ${s.idle} s`, 'ok')
    } else if (o.redelivered) {
      ctx.emit({ hops: ['c1', 'group'], color: COLORS.request, tag, back: true, backColor: COLORS.hit, backTag: '10 entries claimed' })
      ctx.log('c1', `t=${s.idle}  c1 claims c2's 10 entries: delivery count 2, idle reset`, 'ok')
    } else {
      ctx.emit({ hops: ['c1', 'group'], color: COLORS.request, tag, back: true, backColor: COLORS.error, backTag: '10 deleted IDs' })
      ctx.log('c1', `t=${s.idle}  the entries are gone from the stream: XAUTOCLAIM deletes 10 IDs from the PEL`, 'err')
    }
  }
  const after: Step = (ctx) => {
    if (o.redelivered) ctx.emit({ hops: ['c1', 'group'], color: COLORS.request, tag: 'XACK 10 IDs', back: true, backColor: COLORS.hit, backTag: '(integer) 10' })
    if (s.fault !== 'crash') {
      ctx.emit({ hops: ['c2', 'group'], color: COLORS.request, tag: 'XACK 10 IDs', back: true, backColor: o.c2Ack ? COLORS.hit : COLORS.miss, backTag: `(integer) ${o.c2Ack}`, delay: 0.4 })
    }
    if (o.lost) ctx.log('group', `${o.lost} entries were read by c2 and never processed: lost to trimming`, 'err')
    else if (o.twice) ctx.log('c2', `t=${VKSTREAM_SLOW}  c2 finishes too; its XACK replies 0: ${o.twice} entries processed twice`, 'err')
    else if (s.fault === 'crash') ctx.log('group', `c2's 10 entries processed once, by c1, ${s.idle} s late`, 'ok')
    else ctx.log('group', 'every entry processed once, by c2', 'ok')
  }
  return [read, fault, trim, claim, after, () => {}]
}

/** One step of the story per cycle, then a pause before it repeats. */
export function vkstreamCycle(round: number, ctx: SimContext) {
  const steps = vkstreamSteps(vkstreamParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkstreamStats(ctx: SimContext): Stat[] {
  const s = vkstreamParams(ctx.params)
  const o = vkstreamOutcome(s)
  const c2 = s.fault === 'crash' ? 'crashed at 0 s' : `XACK at ${VKSTREAM_SLOW} s`
  return [
    { node: 'app', label: 'XADD rate', value: `${VKSTREAM_RATE}/s`, num: VKSTREAM_RATE },
    { node: 'stream', label: 'Entries kept, at least', value: String(s.maxlen), num: s.maxlen },
    { node: 'stream', label: 'Retention window', value: `${o.window} s`, num: o.window, tone: o.trimmedFirst && o.claimAt !== null ? 'bad' : 'neutral' },
    { node: 'stream', label: 'Entries lost to trimming', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good', failure: o.lost ? 'Pending entries trimmed before the claim' : undefined },
    { node: 'group', label: 'Redelivered entries', value: String(o.redelivered), num: o.redelivered, tone: o.twice ? 'bad' : o.redelivered ? 'good' : 'neutral' },
    o.waited === null
      ? { node: 'group', label: 'Wait before redelivery', value: 'none' }
      : { node: 'group', label: 'Wait before redelivery', value: `${o.waited} s`, num: o.waited },
    { node: 'group', label: 'Delivery count', value: String(o.deliveryCount), num: o.deliveryCount },
    { node: 'c1', label: 'min-idle-time', value: `${o.minIdleMs} ms`, num: o.minIdleMs },
    { node: 'c1', label: 'XAUTOCLAIM deleted IDs', value: String(o.deletedIds), num: o.deletedIds, tone: o.deletedIds ? 'bad' : 'neutral' },
    { node: 'c2', label: 'Consumer c2', value: c2, tone: s.fault === 'crash' ? 'bad' : 'neutral' },
    o.c2Ack === null
      ? { node: 'c2', label: 'XACK reply from c2', value: 'none: crashed' }
      : { node: 'c2', label: 'XACK reply from c2', value: String(o.c2Ack), num: o.c2Ack },
    { node: 'c2', label: 'Processed twice', value: String(o.twice), num: o.twice, tone: o.twice ? 'bad' : 'good' },
  ]
}

export function vkstreamConfig(ctx: SimContext): ConfigFile[] {
  const s = vkstreamParams(ctx.params)
  const o = vkstreamOutcome(s)
  return [{
    node: 'stream',
    path: 'valkey.conf',
    text: ['stream-node-max-bytes 4096', 'stream-node-max-entries 100'].join('\n'),
  }, {
    node: 'c1',
    path: 'this example',
    text: [
      `XADD orders MAXLEN ~ ${s.maxlen} * ...   (${VKSTREAM_RATE} a second)`,
      'XREADGROUP GROUP billing c2 COUNT 10 STREAMS orders >',
      `XAUTOCLAIM orders billing c1 ${o.minIdleMs} 0-0 COUNT 100`,
      `fault: ${faultName[s.fault]}`,
      `c2's batch trimmed after ${o.window} s`,
    ].join('\n'),
  }]
}
