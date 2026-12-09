import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── WAL and checkpoints: what starts a checkpoint, and the full-page images that follow each one ──
//
// PostgreSQL 19 docs 28.5 WAL Configuration: a checkpoint is begun every checkpoint_timeout seconds, or if
// max_wal_size is about to be exceeded, whichever comes first (defaults 5 minutes and 1 GB). If full_page_writes is
// on (the default), the first modification of a data page after each checkpoint logs the entire page, so a smaller
// checkpoint interval increases the volume of WAL. Checkpoint writes are spread so that they finish at
// checkpoint_completion_target (default 0.9) of the interval. If checkpoints caused by WAL happen closer together than
// checkpoint_warning (default 30 s), the server logs a message recommending a larger max_wal_size.
// 19.5 settings: checkpoint_timeout range 30 s to 1 day; max_wal_size is a soft limit; log_checkpoints defaults to on.
// REL_19_STABLE source: xlog.c CalculateCheckpointSegments sets CheckPointSegments =
// (max_wal_size in 16 MB segments) / (1.0 + checkpoint_completion_target), rounded down, and XLogCheckpointNeeded asks
// for a checkpoint once the WAL has advanced CheckPointSegments - 1 segments past the redo point: 33 and 32 segments,
// 512 MB, at 1 GB. xloginsert.c: a block is backed up when its page LSN <= RedoRecPtr. checkpointer.c: the
// "checkpoints are occurring too frequently (%d seconds apart)" message, only for checkpoints caused by WAL.
//
// The story: an application updates rows of a hot table, like Krawl's ip_stats (about 4.2M rows), spread uniformly
// over its 70,000 pages of 8 kB. Simplifications, all this example's: every update changes one row on one page chosen
// at random and writes a 150-byte WAL record; a page's first change after the redo point adds a full 8192-byte image
// (no free-space hole is left out, no wal_compression); the database runs in a steady state, so every checkpoint cycle
// looks the same; a cycle starts at one checkpoint's redo point and ends at the next checkpoint's start; the pages
// dirtied in a cycle are written once by the next checkpoint, over 0.9 of the interval; the background writer, index
// pages, inserts and crash recovery time (lesson 233) are left out.

export interface PgwalSetup { rate: number; timeout: number; maxWal: number }

export const PGWAL_PAGES = 70_000
export const PGWAL_RECORD = 150
export const PGWAL_PAGE = 8192
export const PGWAL_SEGMENT_MB = 16
export const PGWAL_TARGET = 0.9
export const PGWAL_WARNING_S = 30
const MB = 1_048_576
const GB = 1024 * MB

export function pgwalParams(params: Params): PgwalSetup {
  return {
    rate: Number(p(params, 'rate', 300)),
    timeout: Number(p(params, 'timeout', 5)),
    maxWal: Number(p(params, 'maxWal', 1)),
  }
}

/** CheckPointSegments and the WAL distance, in bytes, at which a checkpoint is requested (xlog.c). */
export function pgwalTrigger(maxWalGb: number) {
  const segments = Math.max(1, Math.floor((maxWalGb * 1024) / PGWAL_SEGMENT_MB / (1 + PGWAL_TARGET)))
  return { segments, bytes: (segments - 1) * PGWAL_SEGMENT_MB * MB }
}

/** WAL written in t seconds after a redo point: records plus one full-page image per page first touched. */
function walAfter(rate: number, t: number) {
  const updates = rate * t
  const pages = PGWAL_PAGES * (1 - Math.exp(-updates / PGWAL_PAGES))
  return { updates, pages, bytes: updates * PGWAL_RECORD + pages * PGWAL_PAGE, fpi: pages * PGWAL_PAGE }
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function pgwalOutcome(s: PgwalSetup) {
  const trigger = pgwalTrigger(s.maxWal)
  const timeoutS = s.timeout * 60
  let interval = timeoutS
  let cause: 'time' | 'wal' = 'time'
  if (walAfter(s.rate, timeoutS).bytes > trigger.bytes) {
    cause = 'wal'
    let lo = 0
    let hi = timeoutS
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2
      if (walAfter(s.rate, mid).bytes < trigger.bytes) lo = mid
      else hi = mid
    }
    interval = hi
  }
  const cycle = walAfter(s.rate, interval)
  const perHour = 3600 / interval
  const secondsApart = Math.floor(interval)
  const warning = cause === 'wal' && secondsApart < PGWAL_WARNING_S
  return {
    trigger,
    triggerMb: trigger.bytes / MB,
    cause,
    interval,
    secondsApart,
    perHour: round1(perHour),
    warning,
    pages: Math.round(cycle.pages),
    updates: Math.round(cycle.updates),
    walMb: Math.round(cycle.bytes / MB),
    walMbHour: Math.round((cycle.bytes * perHour) / MB),
    fpiMbHour: Math.round((cycle.fpi * perHour) / MB),
    walGbHour: round1((cycle.bytes * perHour) / GB),
    fpiShare: Math.round((100 * cycle.fpi) / cycle.bytes),
    recordsWithImage: Math.round((100 * cycle.pages) / cycle.updates),
    writesGbHour: round1((cycle.pages * PGWAL_PAGE * perHour) / GB),
    writeMbS: round1((cycle.pages * PGWAL_PAGE) / (PGWAL_TARGET * interval) / MB),
    writeSeconds: Math.round(PGWAL_TARGET * interval),
  }
}

type Step = (ctx: SimContext) => void

function pgwalSteps(s: PgwalSetup): Step[] {
  const o = pgwalOutcome(s)
  const start: Step = (ctx) => {
    ctx.emit({ hops: ['ckpt', 'wal'], color: COLORS.sync, tag: `checkpoint starting: ${o.cause}` })
    ctx.log('ckpt', `LOG:  checkpoint starting: ${o.cause}`, 'info')
    if (o.warning) {
      ctx.log('ckpt', `LOG:  checkpoints are occurring too frequently (${o.secondsApart} seconds apart)`, 'warn')
      ctx.log('ckpt', 'HINT:  Consider increasing the configuration parameter "max_wal_size".', 'warn')
    }
  }
  const first: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'buffers'], color: COLORS.request, tag: 'UPDATE ip_stats', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['buffers', 'wal'], color: COLORS.miss, tag: '8 kB page image + record', delay: 0.4 })
    ctx.log('buffers', 'first change to page 4711 since the redo point: page LSN <= RedoRecPtr', 'warn')
    ctx.log('wal', `record ${PGWAL_RECORD} B + full-page image ${PGWAL_PAGE} B`, 'info')
  }
  const again: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'buffers'], color: COLORS.request, tag: 'UPDATE ip_stats', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['buffers', 'wal'], color: COLORS.sync, tag: `${PGWAL_RECORD} B record only`, delay: 0.4 })
    ctx.log('buffers', 'page 4711 changed again in the same cycle: no image needed', 'ok')
    ctx.log('app', `${s.rate} updates/s; ${o.pages} of ${PGWAL_PAGES} pages first touched per cycle`, 'info')
  }
  const fill: Step = (ctx) => {
    ctx.emit({ hops: ['buffers', 'wal'], color: COLORS.sync, tag: `${o.walMb} MB this cycle` })
    ctx.log('wal', `${o.walMb} MB of WAL since the redo point, ${o.fpiShare}% of it page images`, o.fpiShare > 90 ? 'warn' : 'info')
    ctx.log('wal', o.cause === 'wal'
      ? `${Math.round(o.triggerMb)} MB reached (max_wal_size ${s.maxWal} GB / 1.9) before ${s.timeout} min`
      : `checkpoint_timeout ${s.timeout} min reached before ${Math.round(o.triggerMb)} MB`, o.cause === 'wal' ? 'warn' : 'info')
  }
  const write: Step = (ctx) => {
    ctx.emit({ hops: ['ckpt', 'buffers'], color: COLORS.sync, tag: `${o.pages} dirty buffers` })
    ctx.emit({ hops: ['ckpt', 'data'], color: COLORS.sync, tag: `write over ${o.writeSeconds} s`, delay: 0.4 })
    ctx.log('ckpt', `LOG:  checkpoint complete: wrote ${o.pages} buffers; write=${o.writeSeconds} s; distance=${o.walMb * 1024} kB`, 'ok')
    ctx.log('data', `${o.writeMbS} MB/s of page writes, spread by checkpoint_completion_target 0.9`, 'info')
  }
  const hour: Step = (ctx) => {
    ctx.log('ckpt', `${o.perHour} checkpoints an hour, every ${o.secondsApart} s (${o.cause === 'wal' ? 'num_requested' : 'num_timed'})`, o.cause === 'wal' ? 'warn' : 'info')
    ctx.log('wal', `${o.walGbHour} GB of WAL an hour`, o.walGbHour > 10 ? 'err' : 'info')
  }
  return [start, first, again, fill, write, hour, () => {}]
}

/** One step of a checkpoint cycle per tick: start, first and second change to a page, WAL fills, checkpoint writes. */
export function pgwalCycle(round: number, ctx: SimContext) {
  const steps = pgwalSteps(pgwalParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function pgwalStats(ctx: SimContext): Stat[] {
  const s = pgwalParams(ctx.params)
  const o = pgwalOutcome(s)
  return [
    { node: 'app', label: 'Updates per second', value: `${s.rate}/s`, num: s.rate },
    { node: 'buffers', label: 'Pages first touched', value: String(o.pages), num: o.pages },
    { node: 'buffers', label: 'Records with a page image', value: `${o.recordsWithImage}%`, num: o.recordsWithImage },
    { node: 'wal', label: 'WAL per hour', value: `${o.walGbHour} GB`, num: o.walGbHour, tone: o.walGbHour > 10 ? 'bad' : 'neutral' },
    { node: 'wal', label: 'Page images in WAL', value: `${o.fpiShare}%`, num: o.fpiShare },
    { node: 'wal', label: 'WAL per checkpoint', value: `${o.walMb} MB`, num: o.walMb },
    { node: 'ckpt', label: 'Checkpoints per hour', value: String(o.perHour), num: o.perHour, tone: o.cause === 'wal' ? 'bad' : 'neutral' },
    { node: 'ckpt', label: 'Checkpoint cause', value: o.cause, tone: o.cause === 'wal' ? 'bad' : 'good' },
    { node: 'ckpt', label: 'Seconds apart', value: `${o.secondsApart} s`, num: o.secondsApart },
    { node: 'ckpt', label: 'Too-frequent warning', value: o.warning ? 'logged' : 'none', tone: o.warning ? 'bad' : 'good', failure: o.warning ? 'checkpoints are occurring too frequently' : undefined },
    { node: 'data', label: 'Checkpoint writes per hour', value: `${o.writesGbHour} GB`, num: o.writesGbHour },
    { node: 'data', label: 'Checkpoint write rate', value: `${o.writeMbS} MB/s`, num: o.writeMbS },
  ]
}

export function pgwalConfig(ctx: SimContext): ConfigFile[] {
  const s = pgwalParams(ctx.params)
  const o = pgwalOutcome(s)
  return [
    {
      node: 'ckpt',
      path: 'postgresql.conf',
      text: [
        `checkpoint_timeout = ${s.timeout}min${s.timeout === 5 ? '            # the default' : ''}`,
        `max_wal_size = ${s.maxWal}GB${s.maxWal === 1 ? '                # the default' : ''}`,
        'checkpoint_completion_target = 0.9  # the default',
        'checkpoint_warning = 30s            # the default',
        'full_page_writes = on               # the default',
        'log_checkpoints = on                # the default',
      ].join('\n'),
    },
    {
      node: 'wal',
      path: 'this example',
      text: [
        `trigger: ${s.maxWal * 64} segments / 1.9 = ${o.trigger.segments}; asked at ${o.trigger.segments - 1} = ${Math.round(o.triggerMb)} MB`,
        `cycle: ${Math.round(o.interval)} s, ended by ${o.cause === 'wal' ? 'WAL' : 'checkpoint_timeout'}`,
        `${o.updates} updates x ${PGWAL_RECORD} B + ${o.pages} page images x ${PGWAL_PAGE} B = ${o.walMb} MB`,
        `hot table: ${PGWAL_PAGES} pages, updates spread evenly`,
      ].join('\n'),
    },
    {
      node: 'buffers',
      path: 'SELECT * FROM pg_stat_wal (one hour)',
      text: [
        `wal_records    ${Math.round(o.updates * o.perHour)}`,
        `wal_fpi        ${Math.round(o.pages * o.perHour)}`,
        `wal_bytes      ${o.walMbHour} MB`,
        `wal_fpi_bytes  ${o.fpiMbHour} MB   (new in PostgreSQL 19)`,
      ].join('\n'),
    },
  ]
}
