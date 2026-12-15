import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Valkey replication: replication ID and offset, the backlog, PSYNC partial or full resync, the replica output buffer ──
//
// Valkey docs, Replication (valkey.io/topics/replication): every primary has a replication ID, a pseudo random string
// that marks one history of the dataset, and an offset that grows for every byte of replication stream it produces,
// even with no replica connected; the pair (ID, offset) identifies an exact version of the dataset. A reconnecting
// replica sends PSYNC with the replication ID and the offset it processed. If the primary's backlog still holds the
// bytes after that offset and the ID is known, it sends only those (partial resynchronization); otherwise the replica
// gets a full copy from scratch. A promoted replica keeps its old ID as a secondary ID, valid up to the offset of the
// switch, so the other replicas can still PSYNC after a failover. Full sync: a background process snapshots the
// dataset in RDB format while the primary buffers new writes for the replica; diskless sync is the default
// (repl-diskless-sync yes) and waits repl-diskless-sync-delay, 5 s, for more replicas; the replica stores the snapshot
// in a temporary file and loads it (repl-diskless-load disabled). Dual-channel replication (Valkey 8.0+,
// dual-channel-replication-enabled no by default, needs repl-diskless-sync on the primary) sends the snapshot on one
// connection while the replica itself accumulates the command stream on the other.
// valkey.conf and src/config.c at tag 9.2.2: repl-backlog-size 10mb (Redis's default is 1mb), repl-backlog-ttl 3600,
// the backlog is allocated only once a replica has connected; client-output-buffer-limit replica 256mb 64mb 60: a
// replica is disconnected at once at the hard limit, or when the soft limit stays reached for 60 s; a replica limit
// below repl-backlog-size is raised to repl-backlog-size (networking.c checkClientOutputBufferLimits). During a dual
// channel sync the replica's local buffer is capped by its own replica hard limit. src/replication.c 9.2.2,
// primaryTryPartialResynchronization: an unknown ID, or an offset before repl_backlog->offset or after
// offset + histlen, goes to full resync (+FULLRESYNC <replid> <offset>); otherwise +CONTINUE and the backlog from the
// requested offset.
//
// The story: an app writes to a primary, producing 2 MB of replication stream a second; one replica's link is cut
// for some seconds and comes back. You choose the cut, repl-backlog-size and dual-channel-replication-enabled.
// Simplifications, all this example's: the stream rate is steady at 2 MB a second; the snapshot is 8000 MB and
// streams at 100 MB a second (80 s), and the replica then needs 30 s to load it; the replica reconnects the moment the
// link is back and keeps the same replication ID; a partial resync sends the missed bytes at 100 MB a second; the
// backlog holds exactly repl-backlog-size bytes; buffering for a full sync starts when the snapshot starts, after the
// 5 s delay; the replica reads none of the buffered stream until it has loaded the snapshot; a dropped full sync
// restarts once the replica has finished loading, every 115 s. Fork cost, copy-on-write memory, several replicas,
// repl-timeout, replication throttling (Valkey 9.2) and compression are described, not modelled.

export interface VkbacklogSetup { cut: number; backlog: number; dual: boolean }

/** This example's: MB of replication stream the primary produces each second. */
export const VKBACKLOG_RATE = 2
/** This example's: the RDB snapshot, in MB, and how fast it streams to the replica, MB a second. */
export const VKBACKLOG_RDB_MB = 8000
export const VKBACKLOG_NET = 100
/** This example's: seconds the replica needs to load the snapshot from its temporary file. */
export const VKBACKLOG_LOAD_S = 30
/** repl-diskless-sync-delay, seconds (valkey.conf 9.2.2). */
export const VKBACKLOG_DELAY_S = 5
/** client-output-buffer-limit replica 256mb 64mb 60 (valkey.conf 9.2.2). */
export const VKBACKLOG_HARD_MB = 256
export const VKBACKLOG_SOFT_MB = 64
export const VKBACKLOG_SOFT_S = 60

export function vkbacklogParams(params: Params): VkbacklogSetup {
  return {
    cut: Number(p(params, 'cut', 4)),
    backlog: Number(p(params, 'backlog', 10)),
    dual: Boolean(p(params, 'dual', false)),
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function vkbacklogOutcome(s: VkbacklogSetup) {
  const missed = s.cut * VKBACKLOG_RATE
  const covers = r1(s.backlog / VKBACKLOG_RATE)
  // PSYNC <replid> <offset+1>: partial when every missed byte is still in the backlog
  const partial = missed <= s.backlog
  const transferS = VKBACKLOG_RDB_MB / VKBACKLOG_NET
  const bufferingS = transferS + VKBACKLOG_LOAD_S
  const attemptS = VKBACKLOG_DELAY_S + bufferingS
  // a replica limit below repl-backlog-size is raised to it
  const soft = Math.max(VKBACKLOG_SOFT_MB, s.backlog)
  const hard = Math.max(VKBACKLOG_HARD_MB, s.backlog)
  if (partial) {
    const catchUp = r1(missed / VKBACKLOG_NET)
    return {
      ...s, missed, covers, partial, type: 'partial' as const, reply: '+CONTINUE',
      sent: missed, snapshot: 0, catchUp, backInSync: r1(s.cut + catchUp),
      primaryPeak: missed, replicaPeak: 0, dropAt: null as number | null, fullPerHour: 0,
      soft, hard, transferS, bufferingS, attemptS,
    }
  }
  const streamDuringSync = VKBACKLOG_RATE * bufferingS
  if (s.dual) {
    // the replica accumulates the stream itself, up to its own replica hard limit
    const replicaPeak = Math.min(streamDuringSync, VKBACKLOG_HARD_MB)
    const primaryPeak = Math.max(0, streamDuringSync - VKBACKLOG_HARD_MB)
    return {
      ...s, missed, covers, partial, type: 'full' as const, reply: '+FULLRESYNC',
      sent: VKBACKLOG_RDB_MB + streamDuringSync, snapshot: VKBACKLOG_RDB_MB, catchUp: attemptS,
      backInSync: s.cut + attemptS, primaryPeak, replicaPeak, dropAt: null as number | null, fullPerHour: 1,
      soft, hard, transferS, bufferingS, attemptS,
    }
  }
  // the primary buffers the stream in the replica's output buffer while the snapshot is sent and loaded
  const tSoft = soft / VKBACKLOG_RATE
  const tHard = hard / VKBACKLOG_RATE
  const cutAt = Math.min(tHard, tSoft + VKBACKLOG_SOFT_S)
  const dropped = cutAt < bufferingS
  if (dropped) {
    return {
      ...s, missed, covers, partial, type: 'looping' as const, reply: '+FULLRESYNC',
      sent: VKBACKLOG_RDB_MB, snapshot: VKBACKLOG_RDB_MB, catchUp: null as number | null,
      backInSync: null as number | null, primaryPeak: VKBACKLOG_RATE * cutAt, replicaPeak: 0,
      dropAt: VKBACKLOG_DELAY_S + cutAt, fullPerHour: Math.floor(3600 / attemptS),
      soft, hard, transferS, bufferingS, attemptS,
    }
  }
  return {
    ...s, missed, covers, partial, type: 'full' as const, reply: '+FULLRESYNC',
    sent: VKBACKLOG_RDB_MB + streamDuringSync, snapshot: VKBACKLOG_RDB_MB, catchUp: attemptS,
    backInSync: s.cut + attemptS, primaryPeak: streamDuringSync, replicaPeak: 0, dropAt: null as number | null,
    fullPerHour: 1, soft, hard, transferS, bufferingS, attemptS,
  }
}

type Step = (ctx: SimContext) => void

function vkbacklogSteps(s: VkbacklogSetup): Step[] {
  const o = vkbacklogOutcome(s)
  const write: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'SET order:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
    ctx.emit({ hops: ['primary', 'backlog'], color: COLORS.sync, tag: 'stream bytes', delay: 0.2 })
    ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: 'replication stream', delay: 0.4 })
    ctx.log('primary', `master_repl_offset grows ${VKBACKLOG_RATE} MB a second; the backlog keeps the last ${s.backlog} MB`, 'info')
  }
  const cut: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'SET order:43', back: true, backColor: COLORS.hit, backTag: 'OK' })
    ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: 'replication stream', dropAt: 0.5, dropTag: 'link cut', delay: 0.3 })
    ctx.log('replica', `link down for ${s.cut} s: ${o.missed} MB of stream missed`, 'warn')
    ctx.log('backlog', `the backlog covers the last ${o.covers} s of stream`, o.partial ? 'info' : 'warn')
  }
  const psync: Step = (ctx) => {
    if (o.partial) {
      ctx.emit({ hops: ['replica', 'primary'], color: COLORS.request, tag: 'PSYNC <replid> <offset+1>', back: true, backColor: COLORS.hit, backTag: '+CONTINUE' })
      ctx.emit({ hops: ['backlog', 'primary'], color: COLORS.sync, tag: `${o.missed} MB from the backlog`, delay: 0.4 })
      ctx.log('primary', `Partial resynchronization request accepted. Sending ${o.missed} MB of backlog.`, 'ok')
      return
    }
    ctx.emit({ hops: ['replica', 'primary'], color: COLORS.request, tag: 'PSYNC <replid> <offset+1>', back: true, backColor: COLORS.miss, backTag: '+FULLRESYNC' })
    ctx.log('primary', `Unable to partial resync: the offset is ${o.missed - s.backlog} MB older than the backlog`, 'warn')
  }
  const sync: Step = (ctx) => {
    if (o.partial) {
      ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: `${o.missed} MB missed stream`, back: true, backColor: COLORS.hit, backTag: 'REPLCONF ACK' })
      ctx.log('replica', `Successful partial resynchronization with primary. In sync ${o.catchUp} s later.`, 'ok')
      return
    }
    ctx.emit({ hops: ['primary', 'child'], color: COLORS.sync, tag: 'fork: RDB snapshot', delay: 0 })
    ctx.emit({ hops: ['child', 'replica'], color: COLORS.miss, tag: `${VKBACKLOG_RDB_MB} MB RDB, ${o.transferS} s`, delay: 0.4 })
    if (s.dual) {
      ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: 'stream on the main channel', delay: 0.7 })
      ctx.log('replica', `dual channel: the replica buffers the stream itself, ${o.replicaPeak} MB at most`, 'info')
    } else {
      ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'SET order:44', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.6 })
      ctx.log('primary', `the replica's output buffer grows ${VKBACKLOG_RATE} MB a second while the snapshot is sent and loaded`, 'warn')
    }
  }
  const end: Step = (ctx) => {
    if (o.partial) {
      ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'SET order:45', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: 'replication stream', delay: 0.3 })
      ctx.log('replica', 'sync_partial_ok +1 on the primary; no snapshot needed', 'ok')
      return
    }
    if (o.type === 'looping') {
      ctx.emit({ hops: ['primary', 'replica'], color: COLORS.error, tag: 'output buffer limit', dropAt: 0.6, dropTag: 'replica dropped' })
      ctx.log('primary', `Client scheduled to be closed ASAP for overcoming of output buffer limits (${o.primaryPeak} MB at ${o.dropAt} s).`, 'err')
      ctx.log('replica', `PSYNC again with the snapshot's offset: still outside the backlog, full sync again every ${o.attemptS} s`, 'err')
      return
    }
    ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: s.dual ? 'stream, already buffered' : `${o.primaryPeak} MB buffered stream`, back: true, backColor: COLORS.hit, backTag: 'REPLCONF ACK' })
    ctx.log('replica', `PRIMARY <-> REPLICA sync: Finished with success, back in sync ${o.backInSync} s after the cut began`, 'ok')
  }
  return [write, cut, psync, sync, end, () => {}]
}

/** One step of the cut and the resync per cycle, then a pause before it repeats. */
export function vkbacklogCycle(round: number, ctx: SimContext) {
  const steps = vkbacklogSteps(vkbacklogParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

const typeText = { partial: 'partial (+CONTINUE)', full: 'full (+FULLRESYNC)', looping: 'full, dropped, repeated' } as const

export function vkbacklogStats(ctx: SimContext): Stat[] {
  const s = vkbacklogParams(ctx.params)
  const o = vkbacklogOutcome(s)
  return [
    { node: 'app', label: 'Stream missed in the cut', value: `${o.missed} MB`, num: o.missed },
    { node: 'app', label: 'Replication stream', value: `${VKBACKLOG_RATE} MB/s`, num: VKBACKLOG_RATE },
    { node: 'backlog', label: 'Backlog covers', value: `${o.covers} s`, num: o.covers, tone: o.partial ? 'good' : 'bad' },
    { node: 'backlog', label: 'Offset still in backlog', value: o.partial ? 'yes' : `no: ${o.missed - s.backlog} MB short`, tone: o.partial ? 'good' : 'bad' },
    { node: 'primary', label: 'Replica buffer, peak', value: `${o.primaryPeak} MB`, num: o.primaryPeak, tone: o.type === 'looping' ? 'bad' : 'neutral' },
    { node: 'primary', label: 'Full syncs an hour', value: String(o.fullPerHour), num: o.fullPerHour, tone: o.fullPerHour > 1 ? 'bad' : o.fullPerHour ? 'neutral' : 'good', failure: o.type === 'looping' ? 'The full sync is dropped by the replica output buffer limit and starts again' : undefined },
    { node: 'child', label: 'Snapshot sent', value: o.snapshot ? `${o.snapshot} MB in ${o.transferS} s` : 'not needed', num: o.snapshot },
    { node: 'replica', label: 'Resync type', value: typeText[o.type], tone: o.type === 'partial' ? 'good' : 'bad' },
    { node: 'replica', label: 'Sent to the replica', value: `${o.sent} MB`, num: o.sent },
    o.backInSync === null
      ? { node: 'replica', label: 'Back in sync after', value: 'never', tone: 'bad' }
      : { node: 'replica', label: 'Back in sync after', value: `${o.backInSync} s`, num: o.backInSync, tone: o.partial ? 'good' : 'neutral' },
  ]
}

export function vkbacklogConfig(ctx: SimContext): ConfigFile[] {
  const s = vkbacklogParams(ctx.params)
  const o = vkbacklogOutcome(s)
  return [{
    node: 'primary',
    path: 'valkey.conf (primary)',
    text: [
      `repl-backlog-size ${s.backlog}mb`,
      'repl-backlog-ttl 3600',
      'repl-diskless-sync yes',
      'repl-diskless-sync-delay 5',
      `dual-channel-replication-enabled ${s.dual ? 'yes' : 'no'}`,
      'client-output-buffer-limit replica 256mb 64mb 60',
    ].join('\n'),
  }, {
    node: 'replica',
    path: 'this example',
    text: [
      `link cut for ${s.cut} s at ${VKBACKLOG_RATE} MB of stream a second: ${o.missed} MB missed`,
      `the backlog holds ${s.backlog} MB, ${o.covers} s of stream`,
      o.partial ? `PSYNC answered +CONTINUE: ${o.missed} MB sent` : `PSYNC answered +FULLRESYNC: ${VKBACKLOG_RDB_MB} MB snapshot in ${o.transferS} s, ${VKBACKLOG_LOAD_S} s to load`,
      o.type === 'looping' ? `replica dropped at ${o.dropAt} s with ${o.primaryPeak} MB buffered; it starts again` : `back in sync ${o.backInSync} s after the cut began`,
    ].join('\n'),
  }]
}
