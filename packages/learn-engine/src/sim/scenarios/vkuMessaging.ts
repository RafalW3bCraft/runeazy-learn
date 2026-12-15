import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Pub/Sub against a list used as a queue: the output buffer limit, BRPOP and the BLMOVE processing list ──
//
// Valkey docs, Pub/Sub topic: Pub/Sub has at-most-once delivery; "If the subscriber is unable to handle the message
// (for example, due to an error or a network disconnect) the message is forever lost", and a channel with no
// subscriber drops the message. PUBLISH replies with the number of clients that received it.
// Valkey docs, Client handling, Output Buffer Limits: Pub/Sub clients have a default hard limit of 32 megabytes and a
// soft limit of 8 megabytes per 60 seconds; when a limit is reached the connection is closed and the event logged.
// valkey.conf (9.2.2): the Pub/Sub output buffer class is "32mb 8mb 60" ("A client is immediately disconnected once
// the hard limit is reached, or if the soft limit is reached and remains reached for the specified number of seconds
// (continuously)"); normal clients are "0 0 0", unlimited. src/util.c memtoull: mb = 1024 * 1024 bytes.
// src/server.h getClientType: a client flagged by SUBSCRIBE is in the Pub/Sub class, RESP2 or
// RESP3. src/networking.c checkClientOutputBufferLimits / closeClientOnOutputBufferLimitReached: hard when
// used_mem >= hard_limit_bytes; soft only once elapsed > soft_limit_seconds; logs "Client ... scheduled to be closed
// ASAP for overcoming of output buffer limits." and counts client_output_buffer_limit_disconnections in INFO stats.
// Valkey docs, LMOVE and RPOPLPUSH, Pattern: Reliable queue: a queue read with RPOP or BRPOP "is not reliable as
// messages can be lost, for example ... if the consumer crashes just after the message is received but it is still
// to process"; LMOVE / BLMOVE pushes the element into a processing list at the same time, LREM removes it once
// processed, and another client may push items that stay there too long back to the queue. LMOVE since 6.2.0.
// Sidekiq (wiki Reliability; lib/sidekiq/fetch.rb, lib/sidekiq/client.rb): jobs are LPUSHed to queue:<name> and
// fetched with BRPOP (2 s timeout); "If Sidekiq crashes while processing that job, it is lost forever"; Sidekiq Pro's
// super_fetch uses LMOVE into a private queue and recovers orphans. Default concurrency 5 (lib/sidekiq/config.rb).
//
// The story: a producer sends 1000 messages or jobs a second. The consumer (one subscriber, or one worker running 5
// at a time like Sidekiq's default) stops reading for `away` seconds: a pause, or, with `crash` on, a crash and a
// restart. Simplifications, all this example's: each message takes 1 KiB in the output buffer, framing included; the
// kernel's socket buffers are ignored, so the output buffer grows from the first second; a returning subscriber
// drains its buffer at once; the consumer holds 5 messages or jobs when it stops; a crashed process's connection
// closes at once; a restarted reliable worker moves its own processing list back before anything else (Sidekiq Pro
// waits for the heartbeat to expire, so recovery there takes longer); maxmemory and eviction are not modelled.

export type VkmsgTransport = 'channel' | 'list' | 'reliable'
export interface VkmsgSetup { transport: VkmsgTransport; away: number; crash: boolean }

/** This example's: messages or jobs a second, and the output buffer taken by one message, in KiB. */
export const VKMSG_RATE = 1000
export const VKMSG_MSG_KIB = 1
/** valkey.conf: the Pub/Sub class is 32mb hard, 8mb soft for 60 s; mb is 1024 * 1024 bytes. */
export const VKMSG_HARD_MB = 32
export const VKMSG_SOFT_MB = 8
export const VKMSG_SOFT_S = 60
/** Messages or jobs the consumer holds when it stops: Sidekiq's default concurrency is 5. */
export const VKMSG_IN_HAND = 5

const round1 = (x: number) => Math.round(x * 10) / 10

export function vkmsgParams(params: Params): VkmsgSetup {
  const t = String(p(params, 'transport', 'channel'))
  return {
    transport: (t === 'list' || t === 'reliable' ? t : 'channel') as VkmsgTransport,
    away: Number(p(params, 'away', 10)),
    crash: Boolean(p(params, 'crash', false)),
  }
}

export function vkmsgOutcome(s: VkmsgSetup) {
  const published = s.away * VKMSG_RATE
  const mbPerS = (VKMSG_RATE * VKMSG_MSG_KIB) / 1024
  const hardAt = round1(VKMSG_HARD_MB / mbPerS)
  const softAt = round1(VKMSG_SOFT_MB / mbPerS)
  const softCloseAt = round1(VKMSG_SOFT_MB / mbPerS + VKMSG_SOFT_S)
  const channel = s.transport === 'channel'
  // A paused subscriber keeps its connection; Valkey queues every message in its output buffer until a limit closes it.
  const grows = channel && !s.crash
  const rawMb = grows ? s.away * mbPerS : 0
  const hardHit = grows && rawMb >= VKMSG_HARD_MB
  const softClosed = grows && !hardHit && s.away > softCloseAt
  const closedAt = hardHit ? hardAt : softClosed ? softCloseAt : null
  const bufferPeak = round1(Math.min(rawMb, VKMSG_HARD_MB))
  let lost: number
  let delivered: number
  if (channel) {
    if (s.crash) lost = published + VKMSG_IN_HAND
    else lost = closedAt !== null ? published : 0
    delivered = lost ? 0 : published
  } else {
    // A list keeps every job until a worker takes it. BRPOP removes it at once; BLMOVE keeps a copy in the processing list.
    lost = s.crash && s.transport === 'list' ? VKMSG_IN_HAND : 0
    delivered = published
  }
  const recovered = s.crash && s.transport === 'reliable' ? VKMSG_IN_HAND : 0
  return {
    ...s,
    published,
    bufferPeak,
    hardAt,
    softAt,
    softCloseAt,
    closedAt,
    overSoft: grows && s.away > softAt ? round1(Math.min(s.away, closedAt ?? s.away) - softAt) : 0,
    lost,
    delivered,
    waiting: channel ? 0 : published,
    recovered,
    processing: s.transport === 'reliable' ? VKMSG_IN_HAND : 0,
    connection: !channel ? 'none: the worker uses lists' : s.crash ? 'closed by the crash' : closedAt !== null ? `closed at ${closedAt} s` : 'open',
  }
}

const how: Record<VkmsgTransport, string> = {
  channel: 'PUBLISH jobs to a channel',
  list: 'LPUSH to a list, BRPOP',
  reliable: 'LPUSH to a list, BLMOVE',
}

type Step = (ctx: SimContext) => void

function vkmsgSteps(s: VkmsgSetup): Step[] {
  const o = vkmsgOutcome(s)
  const channel = s.transport === 'channel'
  const send: Step = (ctx) => {
    if (channel) {
      ctx.emit({ hops: ['producer', 'valkey'], color: COLORS.request, tag: 'PUBLISH jobs', back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
      ctx.emit({ hops: ['valkey', 'worker'], color: COLORS.sync, tag: 'message jobs', delay: 0.4 })
      ctx.log('valkey', `${VKMSG_RATE} PUBLISH a second; PUBLISH replies with the number of subscribers that got it`, 'info')
    } else {
      ctx.emit({ hops: ['producer', 'jobs'], color: COLORS.request, tag: 'LPUSH queue:default', back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
      ctx.emit({ hops: ['jobs', 'worker'], color: COLORS.sync, tag: s.transport === 'list' ? 'BRPOP reply' : 'BLMOVE reply', delay: 0.4 })
      if (s.transport === 'reliable') ctx.emit({ hops: ['jobs', 'processing'], color: COLORS.sync, tag: 'moved, same command', delay: 0.5 })
      ctx.log('jobs', `${VKMSG_RATE} LPUSH a second to queue:default`, 'info')
    }
    ctx.log('worker', `the consumer works on ${VKMSG_IN_HAND} at a time`, 'info')
  }
  const stop: Step = (ctx) => {
    if (s.crash) {
      ctx.emit({ hops: ['worker', channel ? 'valkey' : 'jobs'], color: COLORS.error, tag: 'process killed', dropAt: 0.5, dropTag: 'connection gone' })
      ctx.log('worker', `t=0  the consumer crashes with ${VKMSG_IN_HAND} in hand; it restarts after ${s.away} s`, 'err')
    } else {
      ctx.emit({ hops: ['worker', channel ? 'valkey' : 'jobs'], color: COLORS.miss, tag: 'stops reading', dropAt: 0.5, dropTag: `away ${s.away} s` })
      ctx.log('worker', `t=0  the consumer stops reading for ${s.away} s; its connection stays open`, 'warn')
    }
  }
  const during: Step = (ctx) => {
    if (channel) {
      if (s.crash) {
        ctx.emit({ hops: ['producer', 'valkey'], color: COLORS.request, tag: 'PUBLISH jobs', back: true, backColor: COLORS.error, backTag: '(integer) 0' })
        ctx.log('valkey', 'no subscriber on the channel: every message is dropped', 'err')
      } else {
        ctx.emit({ hops: ['producer', 'valkey'], color: COLORS.request, tag: 'PUBLISH jobs', back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
        ctx.emit({ hops: ['valkey', 'worker'], color: COLORS.miss, tag: 'queued in output buffer', dropAt: 0.4, dropTag: 'not read' })
        ctx.log('valkey', `the subscriber's output buffer grows ${round1(VKMSG_RATE * VKMSG_MSG_KIB / 1024)} MB a second; over the 8mb soft limit at ${o.softAt} s`, 'warn')
      }
    } else {
      ctx.emit({ hops: ['producer', 'jobs'], color: COLORS.request, tag: 'LPUSH queue:default', back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
      ctx.log('jobs', `jobs wait in the list: ${o.waiting} after ${s.away} s`, 'info')
    }
  }
  const limit: Step = (ctx) => {
    if (channel && !s.crash) {
      if (o.closedAt !== null) {
        ctx.emit({ hops: ['valkey', 'worker'], color: COLORS.error, tag: 'connection closed', dropAt: 0.6, dropTag: `${o.bufferPeak} MB discarded` })
        ctx.log('valkey', `t=${o.closedAt}  Client ... scheduled to be closed ASAP for overcoming of output buffer limits.`, 'err')
        ctx.log('valkey', 'every later PUBLISH reaches 0 subscribers', 'err')
      } else {
        ctx.emit({ hops: ['valkey', 'worker'], color: COLORS.miss, tag: 'queued in output buffer', dropAt: 0.4, dropTag: `${o.bufferPeak} MB` })
        ctx.log('valkey', `peak ${o.bufferPeak} MB: under the 32mb hard limit, not over 8mb for 60 s`, 'ok')
      }
    } else if (s.transport === 'reliable') {
      ctx.emit({ hops: ['worker', 'processing'], color: COLORS.sync, tag: 'LRANGE processing list', back: true, backColor: COLORS.hit, backTag: `${VKMSG_IN_HAND} jobs` })
      ctx.log('processing', `${VKMSG_IN_HAND} jobs the worker took are still in its processing list`, 'ok')
    } else if (s.transport === 'list') {
      ctx.emit({ hops: ['jobs', 'worker'], color: COLORS.sync, tag: 'BRPOP reply', delay: 0.1 })
      ctx.log('jobs', s.crash ? `the ${VKMSG_IN_HAND} jobs BRPOP returned are in no list any more` : 'BRPOP removed the jobs the worker holds', s.crash ? 'err' : 'info')
    } else {
      ctx.log('valkey', 'the crash closed the connection: Valkey frees the client and its buffer', 'err')
    }
  }
  const back: Step = (ctx) => {
    if (channel) {
      if (o.lost) {
        ctx.emit({ hops: ['worker', 'valkey'], color: COLORS.request, tag: 'SUBSCRIBE jobs', back: true, backColor: COLORS.hit, backTag: 'only new messages' })
        ctx.log('worker', `t=${s.away}  resubscribed: ${o.lost} messages are lost for good`, 'err')
      } else {
        ctx.emit({ hops: ['valkey', 'worker'], color: COLORS.hit, tag: 'buffered messages', delay: 0.1 })
        ctx.log('worker', `t=${s.away}  reads the ${o.delivered} buffered messages; nothing lost`, 'ok')
      }
    } else if (s.transport === 'reliable' && s.crash) {
      ctx.emit({ hops: ['processing', 'jobs'], color: COLORS.sync, tag: 'LMOVE back to queue', back: true, backColor: COLORS.hit, backTag: `${VKMSG_IN_HAND} recovered` })
      ctx.log('processing', `t=${s.away}  the restarted worker moves its ${VKMSG_IN_HAND} jobs back to the queue`, 'ok')
    } else {
      ctx.emit({ hops: ['jobs', 'worker'], color: COLORS.hit, tag: s.transport === 'list' ? 'BRPOP reply' : 'BLMOVE reply', delay: 0.1 })
      if (s.transport === 'reliable') ctx.emit({ hops: ['worker', 'processing'], color: COLORS.hit, tag: 'LREM when done', delay: 0.4 })
      ctx.log('worker', `t=${s.away}  works through the ${o.waiting} waiting jobs${o.lost ? `; ${o.lost} jobs were lost in the crash` : ''}`, o.lost ? 'err' : 'ok')
    }
  }
  return [send, stop, during, limit, back, () => {}]
}

/** One step of the stall and the return per cycle, then a pause before it repeats. */
export function vkmsgCycle(round: number, ctx: SimContext) {
  const steps = vkmsgSteps(vkmsgParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkmsgStats(ctx: SimContext): Stat[] {
  const s = vkmsgParams(ctx.params)
  const o = vkmsgOutcome(s)
  const channel = s.transport === 'channel'
  return [
    { node: 'producer', label: 'Published while away', value: String(o.published), num: o.published },
    { node: 'valkey', label: 'Output buffer peak', value: `${o.bufferPeak} MB`, num: o.bufferPeak, tone: o.closedAt !== null ? 'bad' : o.bufferPeak > VKMSG_SOFT_MB ? 'neutral' : 'good' },
    { node: 'valkey', label: 'Subscriber connection', value: o.connection, tone: channel && o.connection !== 'open' ? 'bad' : 'good', failure: o.closedAt !== null ? 'A subscriber passed its output buffer limit' : undefined },
    { node: 'valkey', label: 'Subscriber buffer limit', value: '32mb hard, 8mb for 60 s' },
    { node: 'jobs', label: 'Jobs waiting, peak', value: channel ? '0: nothing stored' : String(o.waiting), num: o.waiting },
    { node: 'worker', label: 'Messages lost', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good' },
    { node: 'worker', label: 'Delivered after return', value: String(o.delivered), num: o.delivered },
    { node: 'processing', label: 'Jobs recovered', value: String(o.recovered), num: o.recovered, tone: o.recovered ? 'good' : 'neutral' },
    { node: 'processing', label: 'Processing list', value: s.transport === 'reliable' ? `${o.processing} jobs in progress` : 'not used', num: o.processing },
  ]
}

export function vkmsgConfig(ctx: SimContext): ConfigFile[] {
  const s = vkmsgParams(ctx.params)
  const o = vkmsgOutcome(s)
  return [{
    node: 'valkey',
    path: 'valkey.conf (output buffer limits)',
    text: [
      'client-output-buffer-limit normal 0 0 0',
      'client-output-buffer-limit replica 256mb 64mb 60',
      '# and the Pub/Sub class: 32mb 8mb 60',
      'maxmemory-clients 0',
    ].join('\n'),
  }, {
    node: 'producer',
    path: 'this example',
    text: [
      `transport: ${how[s.transport]}`,
      `${VKMSG_RATE} messages a second, ${VKMSG_MSG_KIB} KiB each in an output buffer`,
      `consumer ${s.crash ? 'crashes and restarts after' : 'stops reading for'} ${s.away} s, holding ${VKMSG_IN_HAND}`,
      s.transport === 'channel' && !s.crash ? `buffer passes 8mb at ${o.softAt} s and 32mb at ${o.hardAt} s` : 'no subscriber output buffer grows',
      `lost: ${o.lost}`,
    ].join('\n'),
  }]
}
