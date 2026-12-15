import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── The AOF write path and the automatic rewrite: aof_buf, write(2) against fsync, and auto-aof-rewrite-percentage ──
//
// What the sources say (read 2026-12-15):
// valkey-io/valkey 9.2.2 src/aof.c: feedAppendOnlyFile appends every write command, in RESP, to server.aof_buf.
// flushAppendOnlyFile runs in beforeSleep, before the replies are sent: it write(2)s aof_buf to the AOF and then
// fsyncs by policy. appendfsync always: valkey_fsync (fdatasync on Linux) in the main thread, before the replies
// (networking.c holds the replies of that pass with a write barrier). appendfsync everysec: once at least 1000 ms
// have passed since the last fsync, a fsync job is queued for the background (bio) thread. If a background fsync is
// still running, the write is postponed ("we can try to delay the write for a couple of seconds"): aof_buf stays in
// memory and serverCron / beforeSleep retry; after 2000 ms the write is done anyway, aof_delayed_fsync is counted
// and the server logs "Asynchronous AOF fsync is taking too long (disk is busy?). Writing the AOF buffer without
// waiting for fsync to complete, this may slow down the server." The latency docs (valkey.io/topics/latency) add
// that on Linux write(2) blocks while a fsync on the same file is running. Only always holds the replies; with
// everysec and no the replies go out while the data is still in aof_buf or the page cache. appendfsync no: write(2)
// only; the persistence docs say Linux normally flushes about every 30 seconds.
// src/server.c serverCron: with no child running, auto-aof-rewrite-percentage non-zero and aof_current_size larger
// than auto-aof-rewrite-min-size, growth = aof_current_size * 100 / aof_rewrite_base_size - 100; when growth
// reaches the percentage it logs "Starting automatic rewriting of AOF on N% growth" and calls
// rewriteAppendOnlyFileBackground, which flushes aof_buf, opens a new incremental file for the parent and forks a
// child that writes the new base (RDB format with aof-use-rdb-preamble yes), fsyncing every 4 MB with
// aof-rewrite-incremental-fsync yes (REDIS_AUTOSYNC_BYTES). When it finishes the base size becomes the new base.
// valkey.conf 9.2.2: appendonly no, appendfsync everysec, no-appendfsync-on-rewrite no,
// auto-aof-rewrite-percentage 100, auto-aof-rewrite-min-size 64mb, aof-use-rdb-preamble yes,
// aof-rewrite-incremental-fsync yes; a percentage of 0 disables the automatic rewrite.
//
// The story: one Valkey primary with appendonly yes, taking this example's 2000 writes a second, each about 100
// bytes in the AOF (a SET of a 60-byte value), so the AOF grows by 0.2 MB a second. The live data written as an RDB
// base after a rewrite is this example's 360 MB.
// Simplifications, all this example's: every fsync takes exactly the chosen disk time and write(2) itself is
// instant unless it waits behind a fsync; with everysec and a fsync of 1000 ms or more the fsyncs run back to back;
// a stall is the fsync time past the 2000 ms limit; with always each pass of the event loop pays one fsync and a
// write can wait for the one in progress plus its own (2 x the fsync time); "not on disk, worst" is the age of the
// oldest write a power cut can still lose (always 0, everysec one fsync period plus one fsync time, no the kernel's
// 30 s); MB are 10^6 bytes; the rewrite itself is taken as instant, the base stays 360 MB, the min size never
// binds here, and the fork, the disk load of the child and no-appendfsync-on-rewrite are described, not modelled.

export type VkaofFsync = 'always' | 'everysec' | 'no'
export interface VkaofSetup { fsync: VkaofFsync; disk: number; pct: number }

/** This example's: writes a second. */
export const VKAOF_RATE = 2000
/** This example's: bytes each write adds to the AOF. */
export const VKAOF_BYTES = 100
/** This example's: size of the base after a rewrite, MB. */
export const VKAOF_BASE_MB = 360
/** aof.c: everysec postpones the write for at most 2000 ms while a background fsync runs. */
export const VKAOF_POSTPONE_MS = 2000
/** Persistence docs: with appendfsync no, Linux normally flushes about every 30 seconds. */
export const VKAOF_KERNEL_S = 30
/** valkey.conf: auto-aof-rewrite-min-size 64mb. */
export const VKAOF_MIN_MB = 64

export function vkaofParams(params: Params): VkaofSetup {
  const f = String(p(params, 'fsync', 'everysec'))
  return {
    fsync: (f === 'always' || f === 'no' ? f : 'everysec') as VkaofFsync,
    disk: Number(p(params, 'disk', 2)),
    pct: Number(p(params, 'pct', 100)),
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function vkaofOutcome(s: VkaofSetup) {
  const F = Math.max(1, s.disk)
  const growthMBs = (VKAOF_RATE * VKAOF_BYTES) / 1e6
  const period = s.fsync === 'everysec' ? Math.max(1000, F) : null
  const fsyncs = s.fsync === 'always' ? r1(Math.min(VKAOF_RATE, 1000 / F)) : s.fsync === 'everysec' ? r1(1000 / period!) : 0
  const held = s.fsync === 'everysec' ? Math.min(F, VKAOF_POSTPONE_MS) : 0
  const stall = s.fsync === 'always' ? F : s.fsync === 'everysec' ? Math.max(0, F - VKAOF_POSTPONE_MS) : 0
  const replyWait = s.fsync === 'always' ? 2 * F : stall
  const delayed = s.fsync === 'everysec' && F > VKAOF_POSTPONE_MS ? r1(60000 / period!) : 0
  const notOnDisk = s.fsync === 'always' ? 0 : s.fsync === 'everysec' ? r1((period! + F) / 1000) : VKAOF_KERNEL_S
  const atRisk = Math.round(notOnDisk * VKAOF_RATE)
  const rewriteEvery = s.pct > 0 ? Math.round((VKAOF_BASE_MB * s.pct) / 100 / growthMBs) : null
  const rewrites = rewriteEvery ? r1(3600 / rewriteEvery) : 0
  const aofWorst = s.pct > 0 ? Math.round(VKAOF_BASE_MB * (1 + s.pct / 100)) : Math.round(VKAOF_BASE_MB + growthMBs * 86400)
  const incrMB = s.pct > 0 ? (VKAOF_BASE_MB * s.pct) / 100 : growthMBs * 86400
  const replay = Math.round((incrMB * 1e6) / VKAOF_BYTES)
  return {
    ...s,
    growthMBs,
    period,
    fsyncs,
    held,
    stall,
    replyWait,
    delayed,
    warning: delayed > 0,
    postponed: held > 0,
    notOnDisk,
    atRisk,
    rewriteEvery,
    rewriteMin: rewriteEvery === null ? null : r1(rewriteEvery / 60),
    rewrites,
    aofWorst,
    replay,
  }
}

type Step = (ctx: SimContext) => void

function vkaofSteps(s: VkaofSetup): Step[] {
  const o = vkaofOutcome(s)
  const write: Step = (ctx) => {
    if (s.fsync === 'always') {
      ctx.emit({ hops: ['app', 'main'], color: COLORS.request, tag: 'SET session:4711', back: true, backColor: o.replyWait > 100 ? COLORS.miss : COLORS.hit, backTag: `OK after the fsync, ${o.replyWait} ms` })
      ctx.log('main', 'feedAppendOnlyFile: the SET is appended to aof_buf; the reply waits for this pass\'s fsync', 'info')
    } else {
      ctx.emit({ hops: ['app', 'main'], color: COLORS.request, tag: 'SET session:4711', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('main', 'feedAppendOnlyFile: the SET is appended to aof_buf; the reply goes out in this pass', 'info')
    }
    ctx.log('app', `${VKAOF_RATE} writes a second, about ${VKAOF_BYTES} bytes each in the AOF`, 'info')
  }
  const flush: Step = (ctx) => {
    if (s.fsync === 'always') {
      ctx.emit({ hops: ['main', 'disk'], color: COLORS.sync, tag: `write + fdatasync, ${o.disk} ms`, back: true, backColor: COLORS.hit, backTag: 'on disk' })
      ctx.log('main', `appendfsync always: the main thread fsyncs itself, ${o.disk} ms per pass, ${o.fsyncs} passes a second`, o.disk > 100 ? 'warn' : 'info')
    } else if (s.fsync === 'everysec') {
      ctx.emit({ hops: ['main', 'disk'], color: COLORS.sync, tag: 'write(2) to the page cache' })
      ctx.emit({ hops: ['main', 'bio'], color: COLORS.sync, tag: 'fsync job', delay: 0.3 })
      ctx.emit({ hops: ['bio', 'disk'], color: COLORS.sync, tag: `fdatasync, ${o.disk} ms`, back: true, backColor: COLORS.hit, backTag: 'done', delay: 0.6 })
      ctx.log('bio', `appendfsync everysec: one background fsync every ${o.period} ms, ${o.fsyncs} a second`, 'info')
    } else {
      ctx.emit({ hops: ['main', 'disk'], color: COLORS.sync, tag: 'write(2) to the page cache' })
      ctx.log('main', `appendfsync no: write(2) only; the kernel flushes when it likes, about every ${VKAOF_KERNEL_S} s`, 'warn')
    }
  }
  const busy: Step = (ctx) => {
    if (s.fsync !== 'everysec') {
      ctx.emit({ hops: ['app', 'main'], color: COLORS.request, tag: 'SET session:4712', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('disk', s.fsync === 'always' ? 'not on disk, worst: 0 s; every reply waited for its fsync' : `not on disk, worst: ${o.notOnDisk} s (${o.atRisk} writes)`, s.fsync === 'always' ? 'ok' : 'warn')
      return
    }
    if (o.warning) {
      ctx.emit({ hops: ['app', 'main'], color: COLORS.request, tag: 'SET session:4712', back: true, backColor: COLORS.miss, backTag: `OK after ${o.stall} ms` })
      ctx.emit({ hops: ['main', 'disk'], color: COLORS.error, tag: 'write(2) blocked by the fsync', delay: 0.3 })
      ctx.log('main', `fsync still running after ${VKAOF_POSTPONE_MS} ms: aof_buf has waited long enough`, 'warn')
      ctx.log('main', 'Asynchronous AOF fsync is taking too long (disk is busy?). Writing the AOF buffer without waiting for fsync to complete, this may slow down the server.', 'err')
      ctx.log('main', `write(2) waits behind the fsync: the main thread stalls ${o.stall} ms; aof_delayed_fsync +1`, 'err')
    } else {
      ctx.emit({ hops: ['app', 'main'], color: COLORS.request, tag: 'SET session:4712', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('main', `a fsync is running: the write is postponed, aof_buf held up to ${o.held} ms`, o.held >= 1000 ? 'warn' : 'info')
    }
    ctx.log('disk', `not on disk, worst: ${o.notOnDisk} s (${o.atRisk} writes)`, o.notOnDisk > 1.5 ? 'warn' : 'info')
  }
  const grow: Step = (ctx) => {
    ctx.emit({ hops: ['main', 'disk'], color: COLORS.sync, tag: `+${o.growthMBs} MB a second` })
    if (s.pct > 0) ctx.log('disk', `aof_base_size ${VKAOF_BASE_MB} MB; a rewrite starts at ${o.aofWorst} MB (${s.pct}% growth)`, 'info')
    else ctx.log('disk', `auto-aof-rewrite-percentage 0: the AOF only grows, ${o.aofWorst} MB after a day`, 'err')
  }
  const rewrite: Step = (ctx) => {
    if (s.pct === 0) {
      ctx.emit({ hops: ['main', 'disk'], color: COLORS.sync, tag: '+0.2 MB a second' })
      ctx.log('child', `no automatic rewrite: a restart would replay ${o.replay} commands after a day`, 'err')
      return
    }
    ctx.emit({ hops: ['main', 'child'], color: COLORS.sync, tag: 'fork: BGREWRITEAOF' })
    ctx.emit({ hops: ['child', 'disk'], color: COLORS.sync, tag: `new base, ${VKAOF_BASE_MB} MB RDB`, delay: 0.4 })
    ctx.emit({ hops: ['main', 'disk'], color: COLORS.sync, tag: 'writes to a new incr file', delay: 0.6 })
    ctx.log('main', `Starting automatic rewriting of AOF on ${s.pct}% growth`, 'info')
    ctx.log('child', `every ${o.rewriteMin} min: ${o.rewrites} rewrites an hour; at most ${o.replay} commands to replay`, 'ok')
  }
  return [write, flush, busy, grow, rewrite, () => {}]
}

/** One step of the write path and the rewrite per cycle, then a pause before it repeats. */
export function vkaofCycle(round: number, ctx: SimContext) {
  const steps = vkaofSteps(vkaofParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkaofStats(ctx: SimContext): Stat[] {
  const s = vkaofParams(ctx.params)
  const o = vkaofOutcome(s)
  return [
    { node: 'app', label: 'Write reply wait, worst', value: `${o.replyWait} ms`, num: o.replyWait, tone: o.replyWait > 100 ? 'bad' : 'good' },
    { node: 'app', label: 'Writes a second', value: String(VKAOF_RATE), num: VKAOF_RATE },
    { node: 'main', label: 'Stall per fsync', value: `${o.stall} ms`, num: o.stall, tone: o.stall > 100 ? 'bad' : 'good', failure: o.warning ? 'Asynchronous AOF fsync is taking too long' : undefined },
    { node: 'main', label: 'aof_buf held, worst', value: `${o.held} ms`, num: o.held },
    { node: 'main', label: 'aof_delayed_fsync a minute', value: String(o.delayed), num: o.delayed, tone: o.delayed ? 'bad' : 'good' },
    { node: 'bio', label: 'fsync calls a second', value: String(o.fsyncs), num: o.fsyncs },
    { node: 'bio', label: 'fsync time', value: `${o.disk} ms`, num: o.disk },
    { node: 'disk', label: 'Not on disk, worst', value: `${o.notOnDisk} s`, num: o.notOnDisk, tone: o.notOnDisk > 2 ? 'bad' : 'neutral' },
    { node: 'disk', label: 'Writes at risk', value: String(o.atRisk), num: o.atRisk },
    { node: 'disk', label: 'AOF size, worst', value: `${o.aofWorst} MB`, num: o.aofWorst, tone: s.pct === 0 ? 'bad' : 'neutral' },
    { node: 'child', label: 'Rewrites an hour', value: String(o.rewrites), num: o.rewrites },
    { node: 'child', label: 'Rewrite every', value: o.rewriteMin === null ? 'never' : `${o.rewriteMin} min`, num: o.rewriteMin ?? undefined },
    { node: 'child', label: 'Commands to replay, worst', value: String(o.replay), num: o.replay, tone: s.pct === 0 ? 'bad' : 'neutral' },
  ]
}

export function vkaofConfig(ctx: SimContext): ConfigFile[] {
  const s = vkaofParams(ctx.params)
  const o = vkaofOutcome(s)
  return [{
    node: 'main',
    path: 'valkey.conf',
    text: [
      'appendonly yes',
      `appendfsync ${s.fsync}`,
      'no-appendfsync-on-rewrite no',
      `auto-aof-rewrite-percentage ${s.pct}`,
      'auto-aof-rewrite-min-size 64mb',
      'aof-use-rdb-preamble yes',
      'aof-rewrite-incremental-fsync yes',
    ].join('\n'),
  }, {
    node: 'disk',
    path: 'this example',
    text: [
      `writes: ${VKAOF_RATE} a second, about ${VKAOF_BYTES} bytes each: ${o.growthMBs} MB a second`,
      `fsync time on this disk: ${o.disk} ms`,
      `base after a rewrite: ${VKAOF_BASE_MB} MB`,
      o.rewriteEvery === null ? 'automatic rewrite off' : `rewrite when the AOF reaches ${o.aofWorst} MB: every ${o.rewriteMin} min`,
    ].join('\n'),
  }]
}
